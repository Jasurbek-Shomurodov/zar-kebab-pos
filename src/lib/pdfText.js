import { drawableText, splitSymbolRuns } from './drawableText.js'
import { SYMBOL_FONT_BASE64 } from './symbolFont.js'

// Wrapping measures with the text font, which has no width for symbols, so this wide letter (never
// kept by drawableText) stands in for each one.
const SYMBOL_PLACEHOLDER = '\ua732'

// jsPDF has no font fallback, so lines with symbols are drawn in runs that switch fonts.
export function drawSymbolsInPdf(doc, textFont) {
  doc.addFileToVFS('ZarSymbols.ttf', SYMBOL_FONT_BASE64)
  doc.addFont('ZarSymbols.ttf', 'ZarSymbols', 'normal')
  doc.setFont(textFont)
  const drawText = doc.text.bind(doc)
  const splitText = doc.splitTextToSize.bind(doc)
  doc.splitTextToSize = (text, ...rest) => {
    const runs = splitSymbolRuns(drawableText(text))
    const symbols = runs.filter((_, index) => index % 2).join('').split('')
    const measured = runs.map((run, index) => index % 2 ? SYMBOL_PLACEHOLDER.repeat(run.length) : run).join('')
    return splitText(measured, ...rest).map(line => line.replaceAll(SYMBOL_PLACEHOLDER, () => symbols.shift()))
  }
  doc.text = (text, x, y, options = {}) => {
    const lines = (Array.isArray(text) ? text : [text]).map(line => drawableText(line))
    if (lines.every(line => splitSymbolRuns(line).length === 1)) return drawText(lines, x, y, options)
    const lineHeight = doc.getFontSize() * (options.lineHeightFactor || doc.getLineHeightFactor()) / doc.internal.scaleFactor
    lines.forEach((line, index) => {
      let left = x
      splitSymbolRuns(line).forEach((run, runIndex) => {
        if (!run) return
        doc.setFont(runIndex % 2 ? 'ZarSymbols' : textFont)
        drawText(run, left, y + index * lineHeight)
        left += doc.getTextWidth(run)
      })
    })
    doc.setFont(textFont)
    return doc
  }
}
