import { findVariable, getStaticValue, ReferenceTracker } from '@eslint-community/eslint-utils'

const timers = ['setTimeout', 'setInterval', 'requestAnimationFrame']
const globalObjects = new Set(['global', 'globalThis', 'self', 'window'])
const nodeLoaders = new Map([
  ['module', 'require'],
  ['process', 'getBuiltinModule'],
])
const timerModules = new Set(['node:timers', 'node:timers/promises', 'timers', 'timers/promises'])
const globalTimers = Object.fromEntries(timers.map((name) => [name, { [ReferenceTracker.READ]: true }]))
const transparentExpressions = new Set([
  'ChainExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
])

function unwrap(node) {
  while (node && transparentExpressions.has(node.type)) node = node.expression
  return node
}

function valueUse(node) {
  while (transparentExpressions.has(node.parent?.type) && node.parent.expression === node) {
    node = node.parent
  }
  return node
}

const restrictNativeTimers = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: {
          allowDirectCalls: { type: 'array', uniqueItems: true, items: { enum: timers } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      setTimeout:
        'Native setTimeout belongs in an approved timer owner. Await the operation or use the UI lifecycle event. For real delays, use the existing debounce, retry, or deadline API.',
      setInterval:
        'Native setInterval belongs in an approved polling owner. Subscribe through the polling controller and stop polling when its owner detaches.',
      requestAnimationFrame:
        'Native requestAnimationFrame belongs in an approved frame owner. For DOM readiness, use a ref on the target element or the dialog lifecycle event.',
      timerModule: 'Use the approved timing API. Inside a timer owner, name the permitted native timer explicitly.',
    },
  },
  create(context) {
    const { sourceCode } = context
    const allowed = new Set(context.options[0]?.allowDirectCalls)
    const reported = new WeakSet()
    const staticValue = (node) => (node ? getStaticValue(node, sourceCode.getScope(node))?.value : undefined)
    const keyOf = (node, computed) => (!computed && node.type === 'Identifier' ? node.name : staticValue(node))
    const isTimerModule = (node) => timerModules.has(staticValue(node))

    function report(node, messageId) {
      if (reported.has(node)) return
      reported.add(node)
      context.report({ node, messageId })
    }

    function checkTimer(node, name) {
      const use = valueUse(node)
      if (use.parent?.type === 'TSTypeQuery' || use.parent?.type === 'TSQualifiedName') return
      if (allowed.has(name) && use.parent?.type === 'CallExpression' && use.parent.callee === use) {
        return
      }
      report(node, name)
    }

    function findObjectLiteral(value, seen = new Set()) {
      const node = unwrap(value)
      if (node?.type === 'ObjectExpression') return node
      if (node?.type !== 'Identifier') return undefined
      const variable = findVariable(sourceCode.getScope(node), node)
      if (variable?.defs.length !== 1 || seen.has(variable)) return undefined
      const { node: definition } = variable.defs[0]
      if (definition.type !== 'VariableDeclarator' || definition.id.type !== 'Identifier') return undefined
      seen.add(variable)
      return findObjectLiteral(definition.init, seen)
    }

    function isGlobalBinding(pattern, name) {
      if (pattern.type === 'Identifier') return pattern.name === name
      if (pattern.type === 'AssignmentPattern') return isGlobalBinding(pattern.left, name)
      if (pattern.type !== 'ObjectPattern') return false
      return pattern.properties.some(
        (property) =>
          property.type === 'Property' &&
          globalObjects.has(keyOf(property.key, property.computed)) &&
          isGlobalBinding(property.value, name),
      )
    }

    function isGlobalReceiver(value, seen = new Set()) {
      const node = unwrap(value)
      if (!node || seen.has(node)) return false
      const path = new Set(seen).add(node)
      if (node.type === 'Identifier') {
        const variable = findVariable(sourceCode.getScope(node), node)
        if (!variable?.defs.length) return globalObjects.has(node.name)
        return variable.defs.some(
          ({ node: definition }) =>
            definition.type === 'VariableDeclarator' &&
            isGlobalBinding(definition.id, node.name) &&
            isGlobalReceiver(definition.init, path),
        )
      }
      if (node.type !== 'MemberExpression') return false
      const object = findObjectLiteral(node.object)
      const name = keyOf(node.property, node.computed)
      if (typeof name !== 'string') return false
      if (!object) return globalObjects.has(name) && isGlobalReceiver(node.object, path)
      return object.properties.some(
        (property) =>
          property.type === 'Property' &&
          keyOf(property.key, property.computed) === name &&
          isGlobalReceiver(property.value, path),
      )
    }

    function checkGlobalPattern(pattern) {
      if (pattern.type === 'AssignmentPattern') pattern = pattern.left
      if (pattern.type !== 'ObjectPattern') return
      for (const property of pattern.properties) {
        if (property.type !== 'Property') continue
        const name = keyOf(property.key, property.computed)
        if (timers.includes(name)) report(property.key, name)
        else if (globalObjects.has(name)) checkGlobalPattern(property.value)
      }
    }

    function checkDestructuring(pattern, source) {
      if (pattern.type === 'ObjectPattern' && isGlobalReceiver(source)) checkGlobalPattern(pattern)
    }

    function isNodeLoader(callee) {
      const node = unwrap(callee)
      if (node.type === 'Identifier') {
        return node.name === 'require' && !findVariable(sourceCode.getScope(node), node)?.defs.length
      }
      if (node.type !== 'MemberExpression') return false
      const receiver = unwrap(node.object)
      if (receiver.type !== 'Identifier' || !nodeLoaders.has(receiver.name)) return false
      return (
        keyOf(node.property, node.computed) === nodeLoaders.get(receiver.name) &&
        !findVariable(sourceCode.getScope(receiver), receiver)?.defs.length
      )
    }

    return {
      'Program:exit'(program) {
        const scope = sourceCode.getScope(program)
        const tracker = new ReferenceTracker(scope)
        for (const { node, path } of tracker.iterateGlobalReferences(globalTimers)) {
          checkTimer(node.type === 'Property' ? node.key : node, path[0])
        }
        for (const reference of scope.through) {
          const { identifier } = reference
          if (reference.isRead() && reference.isValueReference !== false && timers.includes(identifier.name)) {
            checkTimer(identifier, identifier.name)
          }
        }
      },
      MemberExpression(node) {
        const name = keyOf(node.property, node.computed)
        if (timers.includes(name) && isGlobalReceiver(node.object)) checkTimer(node, name)
      },
      VariableDeclarator(node) {
        checkDestructuring(node.id, node.init)
      },
      AssignmentExpression(node) {
        checkDestructuring(node.left, node.right)
      },
      ImportDeclaration(node) {
        if (node.importKind === 'type' || !isTimerModule(node.source)) return
        for (const specifier of node.specifiers) {
          if (specifier.importKind === 'type') continue
          if (specifier.type !== 'ImportSpecifier') {
            report(specifier, 'timerModule')
            continue
          }
          const name = keyOf(specifier.imported, false)
          if (name === 'default') report(specifier, 'timerModule')
          if (!timers.includes(name)) continue
          if (!allowed.has(name)) {
            report(specifier, name)
            continue
          }
          for (const variable of sourceCode.getDeclaredVariables(specifier)) {
            for (const reference of variable.references) {
              if (reference.isRead() && reference.isValueReference !== false) {
                checkTimer(reference.identifier, name)
              }
            }
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === 'type' || !isTimerModule(node.source)) return
        for (const specifier of node.specifiers) {
          if (specifier.exportKind === 'type') continue
          const name = specifier.local ? keyOf(specifier.local, false) : undefined
          if (timers.includes(name)) report(specifier, name)
          else if (name === 'default' || !name) report(specifier, 'timerModule')
        }
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== 'type' && isTimerModule(node.source)) report(node, 'timerModule')
      },
      ImportExpression(node) {
        if (isTimerModule(node.source)) report(node, 'timerModule')
      },
      TSImportEqualsDeclaration(node) {
        if (node.importKind !== 'type' && isTimerModule(node.moduleReference.expression)) {
          report(node, 'timerModule')
        }
      },
      CallExpression(node) {
        if (isNodeLoader(node.callee) && isTimerModule(node.arguments[0])) report(node, 'timerModule')
      },
    }
  },
}

export default restrictNativeTimers
