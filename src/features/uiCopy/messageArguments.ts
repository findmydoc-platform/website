import { type MessageFormatElement, parse, TYPE } from '@formatjs/icu-messageformat-parser'

export function messageArguments(message: string): Set<string> {
  const inputs = new Set<string>()
  function visit(elements: MessageFormatElement[]) {
    for (const element of elements) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) continue
      const kind = element.type === TYPE.plural ? element.pluralType : element.type
      inputs.add(`${kind}:${element.value}`)
      if (element.type === TYPE.tag) visit(element.children)
      if (element.type === TYPE.plural || element.type === TYPE.select) {
        for (const option of Object.values(element.options)) visit(option.value)
      }
    }
  }
  visit(parse(message, { requiresOtherClause: true }))
  return inputs
}
