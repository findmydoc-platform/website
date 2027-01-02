import { getStaticValue } from '@eslint-community/eslint-utils'

const globalReceivers = new Set(['global', 'globalThis', 'self', 'window'])
const wrappers = new Set([
  'ChainExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
])

function unwrap(node) {
  while (node && wrappers.has(node.type)) node = node.expression
  return node
}

function memberSource(receiver, name) {
  if (receiver !== 'global') return undefined
  if (name === 'fetch') return 'fetch'
  if (globalReceivers.has(name)) return 'global'
}

const noUiFetch = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { requireClientDirective: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    messages: { fetch: 'Use a named browser operation for HTTP requests in UI code.' },
  },
  create(context) {
    const { sourceCode } = context
    if (
      context.options[0]?.requireClientDirective &&
      !sourceCode.ast.body.some((node) => node.directive === 'use client')
    ) {
      return {}
    }

    function propertyName(node) {
      const key = node.type === 'Property' ? node.key : node.property
      if (!node.computed && key.type === 'Identifier') return key.name
      return getStaticValue(key, sourceCode.getScope(key))?.value
    }

    function writtenSource(target, seen) {
      const { parent } = target
      if (parent.type === 'VariableDeclarator' && parent.id === target && parent.init) {
        return sourceOf(parent.init, seen)
      }
      if (parent.type === 'AssignmentExpression' && parent.operator === '=' && parent.left === target) {
        return sourceOf(parent.right, seen)
      }
      if (parent.type === 'AssignmentPattern' && parent.left === target) {
        return writtenSource(parent, seen)
      }
      if (parent.type === 'Property' && parent.value === target && parent.parent.type === 'ObjectPattern') {
        return memberSource(writtenSource(parent.parent, seen), propertyName(parent))
      }
    }

    function valueBinding(node) {
      for (let scope = sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(node.name)
        const definitions = variable?.defs.filter(
          (definition) =>
            definition.isVariableDefinition !== false &&
            definition.parent?.importKind !== 'type' &&
            definition.node.importKind !== 'type',
        )
        if (definitions?.length) return { variable, definitions }
      }
    }

    function bindingSource(node, seen) {
      const binding = valueBinding(node)
      if (!binding) {
        if (node.name === 'fetch') return 'fetch'
        if (globalReceivers.has(node.name)) return 'global'
        return undefined
      }

      const { variable, definitions } = binding
      if (seen.has(variable) || definitions.length !== 1 || definitions[0].type !== 'Variable') {
        return undefined
      }

      const writes = variable.references.filter((reference) => reference.isWrite())
      const targets = new Set(writes.map((reference) => reference.identifier))
      if (targets.size === 1) return writtenSource(writes[0].identifier, new Set(seen).add(variable))

      const scope = sourceCode.getScope(node).variableScope
      const previous = writes.findLast(
        (reference) => (reference.writeExpr ?? reference.identifier).range[1] <= node.range[0],
      )
      if (!previous || previous.from.variableScope !== scope) return
      const target = previous.identifier
      let assignment = target
      while (['AssignmentPattern', 'Property', 'ObjectPattern'].includes(assignment.parent.type)) {
        assignment = assignment.parent
      }
      const statement = assignment.parent.parent
      if (
        !['VariableDeclaration', 'ExpressionStatement'].includes(statement.type) ||
        !['BlockStatement', 'Program'].includes(statement.parent.type) ||
        statement.parent.range[1] < node.range[1]
      )
        return
      return writtenSource(target, new Set(seen).add(variable))
    }

    function sourceOf(value, seen = new Set()) {
      const node = unwrap(value)
      if (node.type === 'Identifier') return bindingSource(node, seen)

      if (node.type === 'MemberExpression') {
        return memberSource(sourceOf(node.object, seen), propertyName(node))
      }

      if (node.type === 'CallExpression') {
        const callee = unwrap(node.callee)
        if (
          callee.type === 'MemberExpression' &&
          propertyName(callee) === 'bind' &&
          sourceOf(callee.object, seen) === 'fetch'
        ) {
          return 'fetch'
        }
      }
    }

    return {
      CallExpression(node) {
        const callee = unwrap(node.callee)
        const method = callee.type === 'MemberExpression' ? propertyName(callee) : undefined
        if (
          sourceOf(callee) === 'fetch' ||
          ((method === 'call' || method === 'apply') && sourceOf(callee.object) === 'fetch')
        ) {
          context.report({ node, messageId: 'fetch' })
        }
      },
    }
  },
}

export default noUiFetch
