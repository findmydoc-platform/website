import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript-legacy'

const catalogImport = /^@findmydoc-platform\/ui-copy\/(de|en)\.json$/u
const sourceFile = /\.[cm]?[jt]sx?$/u
const testOrStory = /\.(?:stories|story|test|spec)\.[cm]?[jt]sx?$/u
const fixtureDirectory = /\/(?:__fixtures__|__mocks__|__tests__)\//u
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

function loadCompilerOptions(readConfig) {
  const configPath = resolve('tsconfig.json')
  const text = readConfig(configPath)
  if (text === undefined) return {}
  const { config, error } = ts.parseConfigFileTextToJson(configPath, text)
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))

  const parsed = ts.parseJsonConfigFileContent(
    config,
    { ...ts.sys, readFile: readConfig, readDirectory: () => [] },
    dirname(configPath),
    undefined,
    configPath,
  )
  // The scan supplies its own files, so the compiler config does not need to discover inputs.
  const diagnostic = parsed.errors.find(({ code }) => code !== 18003)
  if (diagnostic) throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
  return parsed.options
}

export function checkCopyReferences({ paths, readSource, readConfig = ts.sys.readFile, catalogs, targets = paths }) {
  const options = { noLib: true, noResolve: true }
  const files = new Map()
  const sources = new Set(paths)
  const resolutionOptions = loadCompilerOptions(readConfig)
  const resolutionHost = {
    fileExists: (path) => sources.has(resolve(path)),
    getCurrentDirectory: () => process.cwd(),
  }
  const resolutionCache = ts.createModuleResolutionCache(process.cwd(), (path) => path, resolutionOptions)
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
  const productionUsed = new Set()
  const nonProductionUsed = new Set()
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

  function modulePath(path, moduleName) {
    const { resolvedModule } = ts.resolveModuleName(
      moduleName,
      path,
      resolutionOptions,
      resolutionHost,
      resolutionCache,
    )
    return resolvedModule && resolve(resolvedModule.resolvedFileName)
  }

  function localExportBinding(target, exported, seen) {
    const exportKey = target + '\0' + exported
    if (seen.has(exportKey)) return
    const next = new Set(seen).add(exportKey)
    const { source, checker } = fileFor(target)
    const moduleSymbol = checker.getSymbolAtLocation(source)
    const symbol = moduleSymbol && checker.getExportsOfModule(moduleSymbol).find((item) => item.name === exported)
    const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
    if (declaration && ts.isExportSpecifier(declaration)) {
      const statement = declaration.parent.parent
      if (statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
        return exportBinding(
          statement,
          statement.moduleSpecifier.text,
          (declaration.propertyName ?? declaration.name).text,
          next,
        )
      }
      const local = checker.getExportSpecifierLocalTargetSymbol(declaration)
      return declaredBinding(local?.valueDeclaration ?? local?.declarations?.[0], next)
    }
    if (declaration) return declaredBinding(declaration, next)
    if (exported === 'default') return

    // Per-file type checking leaves export-star edges to the snapshot-based resolver.
    let match
    for (const statement of source.statements) {
      if (!ts.isExportDeclaration(statement) || statement.exportClause || !statement.moduleSpecifier) continue
      if (!ts.isStringLiteral(statement.moduleSpecifier)) continue
      const candidate = exportBinding(statement, statement.moduleSpecifier.text, exported, next)
      if (!candidate) continue
      if (candidate === ambiguousExport || (match && match.origin !== candidate.origin)) return ambiguousExport
      match = candidate
    }
    return match
  }

  function namespaceBinding(node, moduleName) {
    const target = modulePath(node.getSourceFile().fileName, moduleName) ?? moduleName
    return { origin: target + '\0*', value: { kind: 'import', node, moduleName } }
  }

  function declaredBinding(declaration, seen) {
    if (!declaration) return
    if (ts.isNamespaceExport(declaration)) {
      const { moduleSpecifier } = declaration.parent
      if (moduleSpecifier && ts.isStringLiteral(moduleSpecifier)) {
        return namespaceBinding(declaration, moduleSpecifier.text)
      }
    }
    const imported = importDeclaration(declaration)
    if (imported && ts.isStringLiteral(imported.moduleSpecifier)) {
      const moduleName = imported.moduleSpecifier.text
      if (ts.isNamespaceImport(declaration)) return namespaceBinding(declaration, moduleName)
      const name = ts.isImportSpecifier(declaration) ? (declaration.propertyName ?? declaration.name).text : 'default'
      return exportBinding(declaration, moduleName, name, seen)
    }
    return { origin: declaration }
  }

  function declarationOf(node) {
    const { checker } = fileFor(node.getSourceFile().fileName)
    const symbol = checker.getSymbolAtLocation(node)
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0]
  }

  const catalog = (path = '') => ({ kind: 'catalog', path })
  const translator = (messages, namespace) => ({ kind: 'translator', messages, namespace })
  const cache = new WeakMap()
  const unresolved = Symbol('unresolved')
  const missing = Symbol('missing')
  const ambiguousExport = Symbol('ambiguousExport')

  function objectMember(entry) {
    if (ts.isPropertyAssignment(entry)) return resolveValue(entry.initializer) ?? unresolved
    if (ts.isShorthandPropertyAssignment(entry)) {
      const { checker } = fileFor(entry.getSourceFile().fileName)
      return declarationValue(checker.getShorthandAssignmentValueSymbol(entry)?.valueDeclaration) ?? unresolved
    }
    if (ts.isSpreadAssignment(entry)) return resolveValue(entry.expression) ?? unresolved
    return unresolved
  }

  function property(value, key, spreadPath) {
    if (value === unresolved) return unresolved
    if (value?.kind === 'catalog' && key !== undefined && !known.has(value.path)) {
      return catalog(value.path ? `${value.path}.${key}` : key)
    }
    if (value?.kind === 'translator' && translatorMethods.has(key)) return value
    if (value?.kind === 'import') return importValue(value.node, value.moduleName, key)
    if (value?.kind === 'array' && /^\d+$/u.test(key ?? '')) return resolveValue(value.elements[Number(key)])
    if (value?.kind !== 'object') return
    if (key !== undefined) {
      // A later property or spread can replace an earlier value.
      for (const entry of [...value.properties].reverse()) {
        if (ts.isSpreadAssignment(entry)) {
          if (spreadPath?.has(value)) return unresolved
          const member = property(objectMember(entry), key, new Set(spreadPath).add(value))
          if (member?.kind === 'catalog' && !known.has(member.path) && !namespaces.has(member.path)) continue
          if (member !== undefined) return member
        } else if (staticName(entry.name) === key) return objectMember(entry)
        else if (entry.name && ts.isComputedPropertyName(entry.name) && staticName(entry.name) === undefined) {
          return unresolved
        }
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
    return path === '' ? value : path.split('.').reduce((current, part) => property(current, part), value)
  }

  function usesSharedMessages(value, seen = new Set()) {
    if (value?.kind === 'catalog') return true
    if (value?.kind !== 'object' || seen.has(value)) return false
    seen.add(value)
    return value.properties.some((entry) =>
      usesSharedMessages(
        ts.isSpreadAssignment(entry) ? objectMember(entry) : property(value, staticName(entry.name)),
        seen,
      ),
    )
  }

  function exportBinding(node, moduleName, exported, seen = new Set()) {
    const origin = moduleName + '\0' + exported
    if (catalogImport.test(moduleName) && exported === 'default') return { origin, value: catalog() }
    if (
      (moduleName === 'next-intl' && ['createTranslator', 'useTranslations'].includes(exported)) ||
      (moduleName === 'next-intl/server' && exported === 'getTranslations')
    ) {
      return { origin, value: { kind: 'factory', name: exported } }
    }
    const target = modulePath(node.getSourceFile().fileName, moduleName)
    if (target) return localExportBinding(target, exported, seen)
  }

  function bindingValue(binding) {
    if (!binding || binding === ambiguousExport) return
    return binding.value ?? localValue(binding.origin)
  }

  function importValue(node, moduleName, exported) {
    return bindingValue(exportBinding(node, moduleName, exported))
  }

  function unaliasType(node) {
    const seen = new Set()
    while (node && ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
      if (seen.has(node)) return
      seen.add(node)
      const declaration = declarationOf(node.typeName)
      if (!declaration || !ts.isTypeAliasDeclaration(declaration)) break
      node = declaration.type
    }
    return node
  }

  function typedTranslator(type) {
    const node = unaliasType(type)
    if (!node) return
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && node.typeName.text === 'ReturnType') {
      const source = node.typeArguments?.[0]
      if (source && ts.isTypeQueryNode(source)) {
        const fn = resolveValue(source.exprName)
        const value = fn?.kind === 'function' ? resolveValue(fn.expression) : undefined
        if (value?.kind === 'translator') return value
      }
    }
    if (ts.isFunctionTypeNode(node)) {
      const key = unaliasType(node.parameters[0]?.type)
      if (
        key &&
        ts.isTypeOperatorNode(key) &&
        key.operator === ts.SyntaxKind.KeyOfKeyword &&
        ts.isTypeQueryNode(key.type)
      ) {
        const messages = resolveValue(key.type.exprName)
        if (messages?.kind === 'catalog') return translator(messages, '')
      }
    }
  }

  function bindingType(declaration, key) {
    const objectType = unaliasType(declaration.type)
    if (objectType && ts.isTypeLiteralNode(objectType)) {
      return objectType.members.find((member) => ts.isPropertySignature(member) && staticName(member.name) === key)
        ?.type
    }
  }

  function isConstDeclaration(declaration) {
    return declaration && ts.isVariableDeclaration(declaration) && (declaration.parent.flags & ts.NodeFlags.Const) !== 0
  }

  function declarationValue(declaration) {
    return bindingValue(declaredBinding(declaration))
  }

  function localValue(declaration) {
    if (ts.isExportAssignment(declaration)) return resolveValue(declaration.expression)
    if (isConstDeclaration(declaration)) {
      return resolveValue(declaration.initializer)
    }
    if (ts.isParameter(declaration)) return typedTranslator(declaration.type)
    if (ts.isFunctionDeclaration(declaration)) return { kind: 'function', expression: returnedExpression(declaration) }
    if (ts.isBindingElement(declaration)) {
      const pattern = declaration.parent
      const key = ts.isArrayBindingPattern(pattern)
        ? String(pattern.elements.indexOf(declaration))
        : staticName(declaration.propertyName ?? declaration.name)
      const value = property(declarationValue(pattern.parent), key)
      return value ?? typedTranslator(bindingType(pattern.parent, key))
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
      if (!argument || (value?.kind === 'object' && namespace === undefined)) return translator(messages, '')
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
    if (ts.isTemplateExpression(node)) {
      const keys = keysAt(node)
      return keys.length === 1 ? keys[0] : undefined
    }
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

  function keysAt(node, seen = new Set()) {
    if (!node) return []
    if (seen.has(node)) return [undefined]
    seen.add(node)
    if (ts.isIdentifier(node)) {
      const declaration = declarationOf(node)
      if (isConstDeclaration(declaration) && declaration.initializer) {
        const keys = keysAt(declaration.initializer, seen)
        // A use can be narrowed by surrounding control flow. Only follow a single constant value.
        return keys.length === 1 ? keys : [undefined]
      }
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
      return keysAt(node.expression, seen)
    }
    if (ts.isConditionalExpression(node)) {
      return [...new Set([...keysAt(node.whenTrue, new Set(seen)), ...keysAt(node.whenFalse, new Set(seen))])]
    }
    if (ts.isTemplateExpression(node)) {
      return node.templateSpans.reduce(
        (prefixes, span) => {
          const pieces = keysAt(span.expression, new Set(seen))
          return prefixes.flatMap((prefix) =>
            pieces.map((part) =>
              prefix === undefined || part === undefined ? undefined : prefix + part + span.literal.text,
            ),
          )
        },
        [node.head.text],
      )
    }
    return [stringValue(node)]
  }

  function record(node, result, { expand = false, leaf = false, missing = false } = {}) {
    const file = node.getSourceFile()
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file))
    const path = relative(process.cwd(), file.fileName).split(sep).join('/')
    const location = `${path}:${line + 1}:${character + 1}`
    const production =
      path.startsWith('src/') &&
      !path.startsWith('src/stories/') &&
      !fixtureDirectory.test(path) &&
      !testOrStory.test(path)
    const used = production ? productionUsed : nonProductionUsed
    if (result === undefined) dynamic.add(`${location} ${node.getText(file).split('\n')[0]}`)
    else if (missing) unknown.add(`${location} ${result}`)
    else if (contains(result)) used.add(result)
    else if (!leaf && namespaces.has(result)) {
      if (expand) for (const key of known) if (key.startsWith(`${result}.`)) used.add(key)
    } else if (result || leaf) unknown.add(`${location} ${result}`)
  }

  function namespaceFor(value) {
    if (value.namespace === undefined) return unresolved
    return atPath(value.messages, value.namespace)
  }

  function isUnknownNamespace(namespace) {
    if (namespace?.kind === 'catalog') return namespace.path !== '' && !namespaces.has(namespace.path)
    return namespace !== unresolved && namespace?.kind !== 'object'
  }

  function sharedTranslation(namespace, key) {
    let selected = namespace
    const parts = key.split('.')
    for (const [index, part] of parts.entries()) {
      if (selected?.kind === 'catalog') {
        const remainder = parts.slice(index).join('.')
        return catalog(selected.path ? `${selected.path}.${remainder}` : remainder)
      }
      if (selected === unresolved) return unresolved
      if (!usesSharedMessages(selected)) return
      selected = property(selected, part)
      if (selected === undefined) return missing
    }
    return selected
  }

  function checkTranslation(node, target, namespace) {
    if (namespace === unresolved) {
      record(node, undefined)
      return
    }
    if (!usesSharedMessages(namespace) || isUnknownNamespace(namespace)) return

    for (const key of keysAt(node.arguments[0])) {
      const selected = key === undefined ? unresolved : sharedTranslation(namespace, key)
      if (selected?.kind === 'catalog') record(node, selected.path, { leaf: true })
      else if (selected === unresolved) record(node, undefined)
      else if (selected === missing) record(node, [target.namespace, key].filter(Boolean).join('.'), { missing: true })
    }
  }

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const target = resolveValue(node.expression)
      if (target?.kind === 'factory') {
        const value = resolveValue(node)
        if (value.namespace && usesSharedMessages(value.messages)) {
          const namespace = namespaceFor(value)
          if (isUnknownNamespace(namespace)) record(node, namespace?.path ?? value.namespace, { missing: true })
        }
      } else if (target?.kind === 'translator' && usesSharedMessages(target.messages)) {
        checkTranslation(node, target, namespaceFor(target))
      }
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
    unused: [...known].filter((key) => !productionUsed.has(key) && !nonProductionUsed.has(key)).sort(),
    nonProductionOnly: [...nonProductionUsed].filter((key) => !productionUsed.has(key)).sort(),
  }
}

function gitPaths(args) {
  return execFileSync('git', args, { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .map((path) => resolve(path))
}

function printList(title, entries, log = console.log) {
  log(`${title} (${entries.length})`)
  for (const entry of entries) log(`  ${entry}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const staged = process.argv.includes('--staged')
  const snapshot = new Set(
    gitPaths(
      staged ? ['ls-files', '--cached', '-z'] : ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    ).filter((path) => staged || existsSync(path)),
  )
  const paths = [...snapshot].filter((path) => sourceFile.test(path))
  const targets = staged
    ? gitPaths(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).filter((path) => sourceFile.test(path))
    : paths
  if (targets.length) {
    const readSnapshot = (path) =>
      staged
        ? execFileSync('git', ['show', `:${relative(process.cwd(), path)}`], { encoding: 'utf8' })
        : readFileSync(path, 'utf8')
    const result = checkCopyReferences({
      paths,
      targets,
      readConfig: (path) => (snapshot.has(path) ? readSnapshot(path) : undefined),
      readSource: readSnapshot,
      catalogs: {
        de: require('@findmydoc-platform/ui-copy/de.json'),
        en: require('@findmydoc-platform/ui-copy/en.json'),
      },
    })
    if (!staged) {
      printList('Copy keys without a resolved reference', result.unused)
      printList('Copy keys with only non-production references', result.nonProductionOnly)
      printList('Unresolved dynamic copy references', result.dynamic)
    }
    if (result.unknown.length) printList('Unknown copy keys', result.unknown, console.error)
    process.exitCode = result.unknown.length ? 1 : 0
  }
}
