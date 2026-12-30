/** What is alike in every zip file Egret opens. */
import { basename } from 'node:path'

/** Whether an entry of a zip file is a folder, or something a computer added of its own, such as
 * the `__MACOSX` folder of a Mac. */
export const isNotAFile = (name: string): boolean =>
  name.endsWith('/') || name.startsWith('__MACOSX/') || basename(name).startsWith('.')
