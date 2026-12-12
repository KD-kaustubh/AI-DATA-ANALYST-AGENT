import { describe, expect, it } from 'vitest'
import { markAnswer, markFigures } from './figures'
import type { GroundingInfo } from './types'

const grounding = (over: Partial<GroundingInfo>): GroundingInfo => ({
  is_grounded: true,
  checked: [],
  unsupported: [],
  sources: {},
  ...over,
})

describe('markFigures', () => {
  it('marks a verified figure with the steps that hold it', () => {
    const segments = markFigures('West leads with 48,210 in revenue.', grounding({ checked: ['48,210'], sources: { '48,210': [2] } }))
    expect(segments).toEqual([
      { text: 'West leads with ' },
      { text: '48,210', status: 'verified', steps: [2] },
      { text: ' in revenue.' },
    ])
  })

  it('marks a flagged figure', () => {
    const segments = markFigures('Total is 999.', grounding({ is_grounded: false, checked: ['999'], unsupported: ['999'] }))
    expect(segments[1]).toEqual({ text: '999', status: 'flagged', steps: [] })
  })

  it('marks every occurrence of a repeated figure', () => {
    const segments = markFigures('12 and 12', grounding({ checked: ['12', '12'], sources: { '12': [1] } }))
    expect(segments.filter((s) => 'status' in s)).toHaveLength(2)
  })

  it('never marks a number inside a larger number', () => {
    const segments = markFigures('Sold 1,200 units; 200 returned.', grounding({ checked: ['1,200', '200'], unsupported: ['200'], sources: { '1,200': [1] } }))
    expect(segments).toEqual([
      { text: 'Sold ' },
      { text: '1,200', status: 'verified', steps: [1] },
      { text: ' units; ' },
      { text: '200', status: 'flagged', steps: [] },
      { text: ' returned.' },
    ])
  })

  it('leaves unchecked numbers such as 1 and 2 plain', () => {
    const segments = markFigures('Top 2 regions', grounding({}))
    expect(segments).toEqual([{ text: 'Top 2 regions' }])
  })

  it('returns plain text when there is no grounding', () => {
    expect(markFigures('About 40.', null)).toEqual([{ text: 'About 40.' }])
  })

  it('never marks a figure inside a date label', () => {
    const segments = markFigures('In 2025\u201103 sales were 97,961.39, up from 2025 levels.', grounding({ checked: ['97,961.39', '2025'], sources: { '97,961.39': [1], '2025': [1] } }))
    expect(segments).toEqual([
      { text: 'In 2025\u201103 sales were ' },
      { text: '97,961.39', status: 'verified', steps: [1] },
      { text: ', up from ' },
      { text: '2025', status: 'verified', steps: [1] },
      { text: ' levels.' },
    ])
  })

  it('treats a year after a month name as part of a date label', () => {
    const segments = markFigures('Mar 2025 \u2248 97,961.39 and Sept. 2025 too', grounding({ checked: ['97,961.39', '2025'], sources: { '97,961.39': [1], '2025': [1] } }))
    expect(segments.filter((s) => 'status' in s).map((s) => s.text)).toEqual(['97,961.39'])
  })

  it('shows narrow no-break spaces as ordinary spaces', () => {
    expect(markFigures('each\u202forder_date month', null)).toEqual([{ text: 'each order_date month' }])
  })
})

describe('markAnswer', () => {
  it('keeps a bold run bold when a figure sits inside it', () => {
    const segments = markAnswer('**North earned 325,564** in total.', grounding({ checked: ['325,564'], sources: { '325,564': [1] } }))
    expect(segments).toEqual([
      { text: 'North earned ', bold: true },
      { text: '325,564', status: 'verified', steps: [1], bold: true },
      { text: ' in total.', bold: false },
    ])
  })
})
