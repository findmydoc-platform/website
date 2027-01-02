const maxNodes = 64
const globalObjects = new Set(['global', 'globalThis', 'self', 'window'])
const bodyTypes = new Set(['Request', 'Response', 'NextRequest', 'NextResponse'])
const directWrites = new Set(['VariableDeclarator', 'AssignmentExpression', 'AssignmentPattern'])
const wrappers = new Set(['ChainExpression', 'TSNonNullExpression', 'TSSatisfiesExpression'])

function resolved(source) {
  return source === 'jsonPromise' ? 'json' : source
}

function promised(source) {
  return source === 'json' ? 'jsonPromise' : source
}

const noUncheckedJsonAssertion = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          additionalBodyTypes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                module: { type: 'string', minLength: 1 },
                exportName: { type: 'string', minLength: 1 },
              },
              required: ['module', 'exportName'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      unchecked:
        'Receive JSON as unknown. Validate it with a feature schema or runtime guard and handle invalid data. Do not cast it or suppress this rule.',
    },
  },
  create(context) {
    const additionalBodyTypes = context.options[0]?.additionalBodyTypes ?? []
    const returns = new WeakMap()
    const assertions = []

    function binding(node) {
      for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name)
        if (variable) return variable
      }
    }

    function localFunction(node) {
      if (node?.type !== 'Identifier') return node
      const def = binding(node)?.defs[0]
      if (def?.type === 'FunctionName') return def.node
      if (def?.parent?.kind === 'const') return def.node.init
    }

    function results(fn) {
      if (!fn || fn.generator) return []
      return fn.expression ? [fn.body] : (returns.get(fn) ?? [])
    }

    function alternatives(nodes, seen) {
      let source
      for (const node of nodes) {
        const next = origin(node, seen)
        if (next === 'json') return next
        if (next === 'jsonPromise' || !source) source = next
      }
      return source
    }

    function memberName(node) {
      if (node.type !== 'MemberExpression') return
      let { property } = node
      if (!node.computed) return property.name
      if (property.type === 'Identifier') {
        const def = binding(property)?.defs[0]
        if (def?.parent?.kind !== 'const' || def.node.id.type !== 'Identifier') return
        property = def.node.init
      }
      if (property?.type === 'Literal') return property.value
      if (property?.type === 'TemplateLiteral' && !property.expressions.length) return property.quasis[0].value.cooked
    }

    function webName(node) {
      if (node.type === 'MemberExpression') {
        const { object } = node
        if (globalObjects.has(object.name) && !binding(object)?.defs.length) return memberName(node)
        return
      }
      if (node.type !== 'Identifier') return
      const def = binding(node)?.defs[0]
      if (!def) return node.name
      if (def.type === 'ImportBinding' && def.parent?.source?.value === 'next/server') {
        return def.node.imported?.name
      }
    }

    function isUnknownPromise(type) {
      if (type.type !== 'TSTypeReference' || webName(type.typeName) !== 'Promise') return false
      const args = type.typeArguments?.params
      return args?.length === 1 && args[0].type === 'TSUnknownKeyword'
    }

    function isBodyType(type, seen) {
      if (!type || seen.has(type) || seen.size >= maxNodes) return false
      seen.add(type)
      if (type.type === 'TSUnionType' || type.type === 'TSIntersectionType') {
        return type.types.some((member) => isBodyType(member, seen))
      }
      if (type.type !== 'TSTypeReference') return false
      if (bodyTypes.has(webName(type.typeName))) return true
      const def = binding(type.typeName)?.defs[0]
      if (def?.type === 'ImportBinding' && def.node.type === 'ImportSpecifier') {
        return additionalBodyTypes.some(
          ({ module, exportName }) => module === def.parent.source.value && exportName === def.node.imported.name,
        )
      }
      const alias = def?.node
      return alias?.type === 'TSTypeAliasDeclaration' && isBodyType(alias.typeAnnotation, seen)
    }

    function localOrigin(node, seen) {
      const variable = binding(node)
      const def = variable?.defs[0]
      if (!def) return node.name === 'fetch' ? 'fetch' : undefined
      const type = def.name.typeAnnotation?.typeAnnotation
      if (isBodyType(type, seen)) return 'body'
      if (type?.type === 'TSTypeQuery' && webName(type.exprName) === 'fetch') return 'fetch'
      for (let index = variable.references.length - 1; index >= 0; index--) {
        const { identifier, writeExpr } = variable.references[index]
        if (!writeExpr || writeExpr.range[1] > node.range[0]) continue
        if (!directWrites.has(identifier.parent.type)) continue
        const source = origin(writeExpr, seen)
        if (source) return source
        const statement = identifier.parent.parent
        if (
          statement.type === 'ExpressionStatement' &&
          ['BlockStatement', 'Program'].includes(statement.parent.type) &&
          statement.parent.range[1] >= node.range[1]
        )
          return
      }
      if (def.type === 'Parameter' && def.node.params[0] === def.name) {
        const call = [def.node.parent, ...seen].find(
          (candidate) =>
            candidate.type === 'CallExpression' &&
            memberName(candidate.callee) === 'then' &&
            localFunction(candidate.arguments[0]) === def.node,
        )
        if (call) return resolved(origin(call.callee.object, seen))
      }
    }

    function origin(node, seen = new Set()) {
      if (!node || seen.has(node) || seen.size >= maxNodes) return
      seen.add(node)
      if (node.type === 'AwaitExpression') return resolved(origin(node.argument, seen))
      if (wrappers.has(node.type)) return origin(node.expression, seen)
      if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') {
        if (node.typeAnnotation.type === 'TSUnknownKeyword') return origin(node.expression, seen)
        if (isUnknownPromise(node.typeAnnotation)) {
          return origin(node.expression, seen) === 'jsonPromise' ? 'jsonPromise' : undefined
        }
        if (isBodyType(node.typeAnnotation, seen)) return 'body'
        return
      }
      if (node.type === 'ConditionalExpression') return alternatives([node.consequent, node.alternate], seen)
      if (node.type === 'LogicalExpression') {
        if (node.operator === '&&') return origin(node.right, seen)
        return alternatives([node.left, node.right], seen)
      }
      if (node.type === 'Identifier') return localOrigin(node, seen)
      if (node.type === 'MemberExpression' && webName(node) === 'fetch') return 'fetch'
      if (node.type === 'NewExpression' && bodyTypes.has(webName(node.callee))) return 'body'
      if (node.type !== 'CallExpression') return
      const { callee } = node
      if (origin(callee, seen) === 'fetch') return 'body'
      if (callee.type === 'Identifier' && !node.arguments.length) {
        const fn = localFunction(callee)
        if (fn?.params?.length === 0) {
          const result = alternatives(results(fn), seen)
          return fn.async ? promised(result) : result
        }
      }
      const method = memberName(callee)
      if (method === 'then' || method === 'catch') {
        const handler = node.arguments[0]
        const passThrough =
          method === 'catch' ||
          !handler ||
          (handler.type === 'Literal' && handler.value === null) ||
          (handler.type === 'Identifier' && handler.name === 'undefined' && !binding(handler)?.defs.length)
        const values = passThrough ? [callee.object] : results(localFunction(handler))
        const rejected = method === 'then' ? results(localFunction(node.arguments[1])) : results(localFunction(handler))
        return promised(alternatives([...values, ...rejected], seen))
      }
      if (method === 'finally') return origin(callee.object, seen)
      if (method === 'json' && ['Response', 'NextResponse'].includes(webName(callee.object))) return 'body'
      if (
        (method === 'json' || method === 'clone') &&
        !node.arguments.length &&
        origin(callee.object, seen) === 'body'
      ) {
        return method === 'clone' ? 'body' : 'jsonPromise'
      }
    }

    function check(node) {
      if (node.typeAnnotation.type === 'TSUnknownKeyword') return
      const source = origin(node.expression)
      if (source === 'json' || (source === 'jsonPromise' && !isUnknownPromise(node.typeAnnotation))) {
        context.report({ node, messageId: 'unchecked' })
      }
    }

    return {
      ReturnStatement(node) {
        if (!node.argument) return
        const fn = context.sourceCode.getScope(node).variableScope.block
        if (!returns.has(fn)) returns.set(fn, [])
        const values = returns.get(fn)
        if (values.length < maxNodes) values.push(node.argument)
      },
      'TSAsExpression, TSTypeAssertion'(node) {
        assertions.push(node)
      },
      'Program:exit'() {
        assertions.forEach(check)
      },
    }
  },
}

export default noUncheckedJsonAssertion
