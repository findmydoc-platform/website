import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript-legacy'

const catalogImport = /^@findmydoc-platform\/ui-copy\/(de|en)\.json$/u
const sourceFile = /\.[cm]?[jt]sx?$/u
const translatorMethods = new Set(['has', 'markup', 'raw', 'rich'])
const require = createRequire(import.meta.url)

function flattenMessages(messages, base = '') {
  return Object.entries(messages).flatMap(([name, child]) => {
    const key = base ? `${base}.${name}` : name
    return typeof child === 'string' ? [key] : flattenMessages(child, key)
  })
}

function importDeclaration(declaration) {
  for (let node = declaration; node; node = node.parent) {
    if (ts.isImportDeclaration(node)) return node
    if (ts.isSourceFile(node)) break
  }
}

function returnedExpression(fn) {
  if (!fn.body || !ts.isBlock(fn.body)) return fn.body
  const returns = fn.body.statements.filter(ts.isReturnStatement)
  return returns.length === 1 ? returns[0].expression : undefined
}

export function checkCopyReferences({ paths, readSource, catalogs, targets = paths }) {
  const options = { noLib: true, noResolve: true }
  const files = new Map()
  const sources = new Set(paths)
  const leaves = Object.values(catalogs).map((catalog) => new Set(flattenMessages(catalog)))
  const known = new Set(leaves.flatMap((keys) => [...keys]))
  const contains = (key) => leaves.every((keys) => keys.has(key))
  const namespaces = new Set(
    [...known].flatMap((key) =>
      key
        .split('.')
        .slice(0, -1)
        .map((_, i, parts) => parts.slice(0, i + 1).join('.')),
    ),
  )
  const used = new Set()
  const unknown = new Set()
  const dynamic = new Set()

  function fileFor(path) {
    if (files.has(path)) return files.get(path)
    const source = ts.createSourceFile(path, readSource(path), ts.ScriptTarget.Latest, true)
    const host = ts.createCompilerHost(options)
    host.getSourceFile = (name) => (name === path ? source : undefined)
    const checker = ts.createProgram([path], options, host).getTypeChecker()
    const file = { source, checker }
    files.set(path, file)
    return file
  }

  function importedSymbol(path, moduleName, exported) {
    const base = moduleName.startsWith('@/')
      ? resolve('src', moduleName.slice(2))
      : moduleName.startsWith('.')
        ? resolve(dirname(path), moduleName)
        : undefined
    if (!base) return
    const stem = base.replace(/\.[cm]jsx?$/u, '')
    const candidates = [
      base,
      ...['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx'].map((suffix) => stem + suffix),
    ]
    const target = candidates.find((candidate) => sources.has(candidate))
    if (!target) return
    const { source, checker } = fileFor(target)
    const moduleSymbol = checker.getSymbolAtLocation(source)
    return moduleSymbol && checker.getExportsOfModule(moduleSymbol).find((symbol) => symbol.name === exported)
  }

  function declarationOf(node) {
    const { checker } = fileFor(node.getSourceFile().fileName)
    const symbol = checker.getSymbolAtLocation(node)
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0]
  }

  const catalog = (path = '') => ({ kind: 'catalog', path })
  const translator = (messages, namespace) => ({ kind: 'translator', messages, namespace })
  const cache = new WeakMap()

  function property(value, key) {
    if (value?.kind === 'catalog' && key !== undefined && !known.has(value.path)) {
      return catalog(value.path ? `${value.path}.${key}` : key)
    }
    if (value?.kind === 'translator' && translatorMethods.has(key)) return value
    if (value?.kind === 'import') return importValue(value.node, value.moduleName, key)
    if (value?.kind === 'array' && /^\d+$/u.test(key ?? '')) return resolveValue(value.elements[Number(key)])
    if (value?.kind !== 'object') return
    if (key !== undefined) {
      const entry = value.properties.find((item) => staticName(item.name) === key)
      if (entry && ts.isPropertyAssignment(entry)) return resolveValue(entry.initializer)
      if (entry && ts.isShorthandPropertyAssignment(entry)) {
        const { checker } = fileFor(entry.getSourceFile().fileName)
        return declarationValue(checker.getShorthandAssignmentValueSymbol(entry)?.valueDeclaration)
      }
      return
    }
    const choices = value.properties.map((item) => property(value, staticName(item.name) ?? ''))
    const [first, ...others] = choices
    if (
      first?.kind === 'catalog' &&
      others.every((choice) => choice?.kind === 'catalog' && choice.path === first.path)
    ) {
      return first
    }
    if (first?.kind === 'translator' && others.every((choice) => choice === first)) return first
  }

  function staticName(node) {
    if (!node) return
    if (ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text
    if (ts.isComputedPropertyName(node)) return stringValue(node.expression)
  }

  function stringValue(node) {
    const value = resolveValue(node)
    return typeof value === 'string' ? value : undefined
  }

  function atPath(value, path) {
    return path.split('.').filter(Boolean).reduce(property, value)
  }

  function usesSharedMessages(value) {
    return (
      value?.kind === 'catalog' ||
      (value?.kind === 'object' &&
        value.properties.some((item) => usesSharedMessages(property(value, staticName(item.name)))))
    )
  }

  function importValue(node, moduleName, exported) {
    if (catalogImport.test(moduleName) && exported === 'default') return catalog()
    if (moduleName === 'next-intl' && ['createTranslator', 'useTranslations'].includes(exported)) {
      return { kind: 'factory', name: exported }
    }
    if (moduleName === 'next-intl/server' && exported === 'getTranslations') {
      return { kind: 'factory', name: exported }
    }
    return declarationValue(importedSymbol(node.getSourceFile().fileName, moduleName, exported)?.valueDeclaration)
  }

  function typeNamespace(node) {
    if (!node) return
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      const declaration = declarationOf(node.typeName)
      if (declaration && ts.isTypeAliasDeclaration(declaration)) return typeNamespace(declaration.type)
    }
    if (ts.isFunctionTypeNode(node)) return typeNamespace(node.parameters[0]?.type)
    if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.KeyOfKeyword) return typeNamespace(node.type)
    if (ts.isTypeQueryNode(node)) return resolveValue(node.exprName)
  }

  function declarationValue(declaration) {
    if (!declaration) return
    const imported = importDeclaration(declaration)
    if (imported && ts.isStringLiteral(imported.moduleSpecifier)) {
      const moduleName = imported.moduleSpecifier.text
      if (ts.isNamespaceImport(declaration)) return { kind: 'import', node: declaration, moduleName }
      const name = ts.isImportSpecifier(declaration) ? (declaration.propertyName ?? declaration.name).text : 'default'
      return importValue(declaration, moduleName, name)
    }
    if (ts.isVariableDeclaration(declaration) && declaration.parent.flags & ts.NodeFlags.Const) {
      return resolveValue(declaration.initializer)
    }
    if (ts.isParameter(declaration)) {
      const messages = typeNamespace(declaration.type)
      if (messages?.kind === 'catalog') return translator(messages, '')
    }
    if (ts.isFunctionDeclaration(declaration)) return { kind: 'function', expression: returnedExpression(declaration) }
    if (ts.isBindingElement(declaration)) {
      const pattern = declaration.parent
      const key = ts.isArrayBindingPattern(pattern)
        ? String(pattern.elements.indexOf(declaration))
        : staticName(declaration.propertyName ?? declaration.name)
      return property(declarationValue(pattern.parent), key)
    }
  }

  function callValue(node) {
    const target = resolveValue(node.expression)
    const [argument] = node.arguments
    if (target?.kind === 'function') return resolveValue(target.expression)
    if (target?.kind === 'factory') {
      const value = resolveValue(argument)
      const namespace = value?.kind === 'object' ? property(value, 'namespace') : value
      const messages = target.name === 'createTranslator' ? property(value, 'messages') : catalog()
      if (
        !argument ||
        (value?.kind === 'object' && !value.properties.some((entry) => staticName(entry.name) === 'namespace'))
      ) {
        return translator(messages, '')
      }
      return translator(messages, typeof namespace === 'string' ? namespace : undefined)
    }
    if (
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'Promise' &&
      node.expression.name.text === 'all'
    )
      return resolveValue(argument)
  }

  function resolveValue(node) {
    if (!node) return
    if (cache.has(node)) return cache.get(node)
    cache.set(node, undefined)
    const value = evaluate(node)
    cache.set(node, value)
    return value
  }

  function evaluate(node) {
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text
    if (ts.isIdentifier(node)) return declarationValue(declarationOf(node))
    if (ts.isQualifiedName(node)) return property(resolveValue(node.left), node.right.text)
    if (ts.isPropertyAccessExpression(node)) return property(resolveValue(node.expression), node.name.text)
    if (ts.isElementAccessExpression(node))
      return property(resolveValue(node.expression), stringValue(node.argumentExpression))
    if (ts.isCallExpression(node)) return callValue(node)
    if (ts.isObjectLiteralExpression(node)) return { kind: 'object', properties: node.properties }
    if (ts.isArrayLiteralExpression(node)) return { kind: 'array', elements: node.elements }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
      return { kind: 'function', expression: returnedExpression(node) }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      return resolveValue(node.expression)
    if (ts.isConditionalExpression(node)) {
      const first = resolveValue(node.whenTrue)
      const second = resolveValue(node.whenFalse)
      if (first === second || (first?.kind === 'catalog' && second?.kind === 'catalog' && first.path === second.path))
        return first
      if (
        first?.kind === 'translator' &&
        first.messages?.kind === 'catalog' &&
        second?.kind === 'translator' &&
        second.messages?.path === first.messages.path &&
        second.namespace === first.namespace
      )
        return first
      if (first?.kind === 'translator' && second?.kind === 'translator') {
        return translator(first.messages ?? second.messages, undefined)
      }
      const knownBranch = first ?? second
      if (knownBranch?.kind === 'translator' || knownBranch?.kind === 'catalog') return knownBranch
    }
    if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return resolveValue(node.right)
      if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = stringValue(node.left)
        const right = stringValue(node.right)
        if (left !== undefined && right !== undefined) return left + right
      }
    }
  }

  function keysAt(node) {
    if (!node) return []
    if (ts.isConditionalExpression(node)) return [...new Set([...keysAt(node.whenTrue), ...keysAt(node.whenFalse)])]
    if (ts.isTemplateExpression(node)) {
      return node.templateSpans.reduce(
        (prefixes, span) =>
          prefixes.flatMap((prefix) =>
            keysAt(span.expression).map((part) =>
              prefix === undefined || part === undefined ? undefined : prefix + part + span.literal.text,
            ),
          ),
        [node.head.text],
      )
    }
    return [stringValue(node)]
  }

  function record(node, result, { expand = false, leaf = false, missing = false } = {}) {
    const file = node.getSourceFile()
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file))
    const location = `${relative(process.cwd(), file.fileName)}:${line + 1}:${character + 1}`
    if (result === undefined) dynamic.add(`${location} ${node.getText(file).split('\n')[0]}`)
    else if (missing) unknown.add(`${location} ${result}`)
    else if (contains(result)) used.add(result)
    else if (!leaf && namespaces.has(result)) {
      if (expand) for (const key of known) if (key.startsWith(`${result}.`)) used.add(key)
    } else if (result || leaf) unknown.add(`${location} ${result}`)
  }

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const target = resolveValue(node.expression)
      if (target?.kind === 'translator' && usesSharedMessages(target.messages) && target.namespace !== undefined) {
        for (const key of keysAt(node.arguments[0])) {
          if (key === undefined) {
            record(node, undefined)
            continue
          }
          const path = [target.namespace, key].filter(Boolean).join('.')
          const selected = atPath(target.messages, path)
          if (selected?.kind === 'catalog') record(node, selected.path, { leaf: true })
          else record(node, path, { missing: true })
        }
      } else if (target?.kind === 'translator' && usesSharedMessages(target.messages)) record(node, undefined)
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isBindingElement(node)) {
      const value = ts.isBindingElement(node) ? declarationValue(node) : resolveValue(node)
      if (value?.kind === 'catalog') {
        record(node, value.path)
      } else if (ts.isElementAccessExpression(node)) {
        const receiver = resolveValue(node.expression)
        if (receiver?.kind === 'catalog' && !known.has(receiver.path)) {
          for (const key of keysAt(node.argumentExpression)) record(node, property(receiver, key)?.path)
        }
      }
    }
    if (ts.isSpreadAssignment(node)) {
      const value = resolveValue(node.expression)
      if (value?.kind === 'catalog') record(node, value.path, { expand: true })
    }
    ts.forEachChild(node, visit)
  }

  for (const path of targets) {
    const { source } = fileFor(path)
    if (source.parseDiagnostics.length) throw new Error(`Cannot parse ${relative(process.cwd(), path)}`)
    visit(source)
  }

  return {
    unknown: [...unknown].sort(),
    dynamic: [...dynamic].sort(),
    unused: [...known].filter((key) => !used.has(key)).sort(),
  }
}

function gitPaths(args) {
  return execFileSync('git', args, { encoding: 'utf8' })
    .split('\0')
    .filter((path) => sourceFile.test(path))
    .map((path) => resolve(path))
}

function printList(title, entries, log = console.log) {
  log(`${title} (${entries.length})`)
  for (const entry of entries) log(`  ${entry}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const staged = process.argv.includes('--staged')
  const paths = [
    ...new Set(
      gitPaths(
        staged ? ['ls-files', '--cached', '-z'] : ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      ),
    ),
  ].filter((path) => staged || existsSync(path))
  const targets = staged ? gitPaths(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']) : paths
  if (targets.length) {
    const result = checkCopyReferences({
      paths,
      targets,
      readSource: (path) =>
        staged
          ? execFileSync('git', ['show', `:${relative(process.cwd(), path)}`], { encoding: 'utf8' })
          : readFileSync(path, 'utf8'),
      catalogs: {
        de: require('@findmydoc-platform/ui-copy/de.json'),
        en: require('@findmydoc-platform/ui-copy/en.json'),
      },
    })
    if (!staged) {
      printList('Copy keys without a resolved website reference', result.unused)
      printList('Unresolved dynamic copy references', result.dynamic)
    }
    if (result.unknown.length) printList('Unknown copy keys', result.unknown, console.error)
    process.exitCode = result.unknown.length ? 1 : 0
  }
}
