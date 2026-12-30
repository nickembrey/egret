/** What the example's service worker and its page say to each other. The worker first asks a tab
 * whether it holds a run, and only a tab that answers HERE gets the question itself, which can
 * carry what a visitor adds. */
export interface Looking {
  run: string | null
}
export const HERE = 'here'
export interface Question extends Looking {
  method: string
  url: string
  body: ArrayBuffer | null
}
export interface Reply {
  status: number
  type: string
  body: string | Uint8Array<ArrayBuffer>
}
/** The addresses that Egret answers. All others are files of the site. */
export const OURS = /^\/(api|files)\//
