import { describe, expect, it } from 'vitest'
import { splitBold } from './format'

describe('splitBold', () => {
  it('splits **bold** runs out of plain text', () => {
    expect(splitBold('Top is **Keyboard**, then mice')).toEqual([
      { text: 'Top is ', bold: false },
      { text: 'Keyboard', bold: true },
      { text: ', then mice', bold: false },
    ])
  })

  it('leaves text without markers alone', () => {
    expect(splitBold('2 * 3 = 6')).toEqual([{ text: '2 * 3 = 6', bold: false }])
  })

  it('drops a marker left unpaired when a figure split the run', () => {
    expect(splitBold('** units, the most')).toEqual([{ text: ' units, the most', bold: false }])
  })
})
