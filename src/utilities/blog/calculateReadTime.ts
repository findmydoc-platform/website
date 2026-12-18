import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'

export function estimateReadMinutes(content: SerializedEditorState | undefined | null): number | null {
  if (!content) return null

  try {
    const extractText = (node: unknown): string => {
      if (!node || typeof node !== 'object') return ''

      const nodeObj = node as Record<string, unknown>

      if (nodeObj.type === 'text' && typeof nodeObj.text === 'string') {
        return nodeObj.text
      }

      if (Array.isArray(nodeObj.children)) {
        return nodeObj.children.map(extractText).join(' ')
      }

      if (nodeObj.root && typeof nodeObj.root === 'object') {
        return extractText(nodeObj.root)
      }

      return ''
    }

    const text = extractText(content)
    const wordCount = text.split(/\s+/).filter((word) => word.length > 0).length

    if (wordCount === 0) return null

    return wordCount < 200 ? 0 : Math.ceil(wordCount / 200)
  } catch (error) {
    console.error('Error calculating read time:', error)
    return null
  }
}

export function calculateReadTime(content: SerializedEditorState | undefined | null): string {
  const minutes = estimateReadMinutes(content)
  if (minutes === null) return ''
  return minutes === 0 ? '< 1 min read' : `${minutes} min read`
}
