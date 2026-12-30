/** Builds Egret into the folder `dist`: what is started, and the program it starts, which after an
 * update is that of another version. */
import { bundleInto } from './bundle.mjs'

await bundleInto('dist', { egret: 'src/egret.ts', program: 'src/program.ts' })
