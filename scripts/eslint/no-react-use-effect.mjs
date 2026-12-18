const message =
  'React useEffect is forbidden. Derive values during render, run user actions in their handlers, or reset state by key or reducer transition. Load initial route data on the server. Use a callback ref for DOM work or useSyncExternalStore for a real external subscription with cleanup.'

function propertyName(node, computed) {
  if (!node) return undefined
  if (!computed && node.type === 'Identifier') return node.name
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked
  return undefined
}

function unwrap(node) {
  while (
    node &&
    ['ChainExpression', 'TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'].includes(
      node.type,
    )
  ) {
    node = node.expression
  }
  return node
}

function staysInModule(identifier) {
  let node = identifier
  let parent = node.parent
  while (
    parent &&
    (unwrap(parent) === unwrap(node) || (parent.type === 'ConditionalExpression' && parent.test !== node))
  ) {
    node = parent
    parent = node.parent
  }
  if (parent?.type === 'MemberExpression' && parent.object === node) return true
  if (parent?.type === 'VariableDeclarator' && parent.init === node) {
    return (
      parent.id.type === 'ObjectPattern' ||
      (parent.id.type === 'Identifier' && parent.parent?.parent?.type !== 'ExportNamedDeclaration')
    )
  }
  return (
    parent?.type === 'AssignmentExpression' &&
    parent.right === node &&
    (parent.left.type === 'Identifier' || parent.left.type === 'ObjectPattern')
  )
}

const noReactUseEffect = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      effect: message,
      moduleAccess: 'Import supported React APIs statically by name. ' + message,
    },
  },
  create(context) {
    const { sourceCode } = context

    function binding(identifier) {
      let scope = sourceCode.getScope(identifier)
      while (scope) {
        const variable = scope.set.get(identifier.name)
        if (variable) return variable
        scope = scope.upper
      }
      return undefined
    }

    function isReactModuleLoad(node) {
      if (node.type === 'ImportExpression') return propertyName(node.source, true) === 'react'
      if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || node.callee.name !== 'require') {
        return false
      }

      return propertyName(node.arguments[0], true) === 'react' && !binding(node.callee)?.defs.length
    }

    function isReactNamespace(candidate, seen = new Set()) {
      const node = unwrap(candidate)
      if (!node) return false
      if (isReactModuleLoad(node)) return true
      if (node.type === 'AwaitExpression') return isReactNamespace(node.argument, seen)
      if (node.type === 'ConditionalExpression') {
        return isReactNamespace(node.consequent, seen) || isReactNamespace(node.alternate, seen)
      }
      if (node.type !== 'Identifier') return false

      const variable = binding(node)
      if (!variable) return node.name === 'React'
      if (seen.has(variable)) return false
      seen.add(variable)

      const namespaceImport = variable.defs.some(({ node: definition, parent, type }) => {
        if (type !== 'ImportBinding' || parent?.source?.value !== 'react') return false

        return (
          definition.type === 'ImportNamespaceSpecifier' ||
          definition.type === 'ImportDefaultSpecifier' ||
          (definition.type === 'ImportSpecifier' && propertyName(definition.imported, false) === 'default')
        )
      })

      return (
        namespaceImport || variable.references.some(({ writeExpr }) => writeExpr && isReactNamespace(writeExpr, seen))
      )
    }

    function reactDestructuring(pattern, source) {
      if (pattern.type !== 'ObjectPattern' || !isReactNamespace(source)) return
      for (const property of pattern.properties) {
        if (property.type === 'RestElement') {
          context.report({ node: property, messageId: 'moduleAccess' })
          continue
        }

        const name = propertyName(property.key, property.computed)
        if (name === 'useEffect') context.report({ node: property.key, messageId: 'effect' })
        else if (name === undefined) context.report({ node: property.key, messageId: 'moduleAccess' })
      }
    }

    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'react' || node.importKind === 'type') return
        for (const specifier of node.specifiers) {
          if (
            specifier.type === 'ImportSpecifier' &&
            specifier.importKind !== 'type' &&
            propertyName(specifier.imported, false) === 'useEffect'
          ) {
            context.report({ node: specifier, messageId: 'effect' })
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source?.value !== 'react' || node.exportKind === 'type') return
        for (const specifier of node.specifiers) {
          if (specifier.exportKind === 'type') continue
          const name = propertyName(specifier.local, false)
          if (name === 'useEffect') context.report({ node: specifier, messageId: 'effect' })
          else if (name === 'default' || specifier.type === 'ExportNamespaceSpecifier')
            context.report({ node: specifier, messageId: 'moduleAccess' })
        }
      },
      ExportAllDeclaration(node) {
        if (node.source.value === 'react' && node.exportKind !== 'type') {
          context.report({ node, messageId: 'moduleAccess' })
        }
      },
      ImportExpression(node) {
        if (isReactModuleLoad(node)) context.report({ node, messageId: 'moduleAccess' })
      },
      CallExpression(node) {
        if (isReactModuleLoad(node)) context.report({ node, messageId: 'moduleAccess' })
      },
      TSImportEqualsDeclaration(node) {
        if (node.moduleReference.expression?.value === 'react' && node.importKind !== 'type') {
          context.report({ node, messageId: 'moduleAccess' })
        }
      },
      MemberExpression(node) {
        const name = propertyName(node.property, node.computed)
        if (name !== 'useEffect' && name !== 'default' && name !== undefined) return
        if (!isReactNamespace(node.object)) return

        context.report({ node: node.property, messageId: name === 'useEffect' ? 'effect' : 'moduleAccess' })
      },
      VariableDeclarator(node) {
        reactDestructuring(node.id, node.init)
      },
      AssignmentExpression(node) {
        reactDestructuring(node.left, node.right)
      },
      Identifier(node) {
        if (
          node.parent.type.startsWith('Import') ||
          node.parent.type === 'TSTypeQuery' ||
          node.parent.type === 'TSQualifiedName'
        )
          return
        if (staysInModule(node) || !isReactNamespace(node)) return
        const reference = binding(node)?.references.find(({ identifier }) => identifier === node)
        if (reference?.isRead() && reference.isValueReference !== false) {
          context.report({ node, messageId: 'moduleAccess' })
        }
      },
    }
  },
}

export default noReactUseEffect
