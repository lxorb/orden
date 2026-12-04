import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: Object, screen: {}, app: {}, nativeTheme: {} }))
const { printOptions } = await import('../src/windows')
describe("a page printed to PDF on the core's word", () => {
  it('keeps the paper, margins and background the DevTools call asked for', () => {
    expect(
      printOptions({
        landscape: true,
        paperWidth: 8.27,
        paperHeight: 11.69,
        marginTop: 0.5,
        marginBottom: 0.5,
        marginLeft: 0.4,
        marginRight: 0.4,
        printBackground: true,
        displayHeaderFooter: false,
        preferCSSPageSize: false,
        transferMode: 'ReturnAsBase64',
      }),
    ).toEqual({
      landscape: true,
      printBackground: true,
      displayHeaderFooter: false,
      preferCSSPageSize: false,
      pageSize: { width: 8.27, height: 11.69 },
      margins: { top: 0.5, bottom: 0.5, left: 0.4, right: 0.4 },
    })
    expect(printOptions(null)).toMatchObject({ landscape: false, margins: { top: 0, left: 0 } })
  })
})
