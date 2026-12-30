/** What a command is, and what it is given. */

/** What was typed after `node dist/egret.mjs` and the command's name. */
export interface Typed {
  /** The data folder, as a whole path. */
  data: string
  words: string[]
  options: {
    copies?: string
    title?: string
    copy?: string
    port: string
    duplex: boolean
    'no-names': boolean
  }
}

export interface Command {
  name: string
  /** How it is typed, said when it was typed another way. */
  usage: string
  /** Its lines in the help. A command that only Egret itself uses has none. */
  help?: string
  /** Whether what was typed is something the command can do. */
  accepts(typed: Typed): boolean
  /** Whether it can be used on a data folder that only a later Egret can read. */
  worksOnNewerFolder?: true
  run(typed: Typed): Promise<void>
}
