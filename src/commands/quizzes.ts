/** The `quizzes` command: lists the quizzes and the printings of the folder. */
import { resolve } from 'node:path'
import { existingPrintings } from '../printing/record'
import { listQuizSlugs, loadQuiz } from '../quiz/files'
import { messageOf } from '../shared/errors'
import { quizPath } from '../storage/paths'
import type { Command } from './command'

export const quizzesCommand: Command = {
  name: 'quizzes',
  usage: 'quizzes',
  help: '  node dist/egret.mjs quizzes                     list the quizzes in the data folder',
  accepts: () => true,
  async run({ data }) {
    for (const slug of await listQuizSlugs(data)) console.log(await quizLine(data, slug))
    console.log(`printings: ${(await existingPrintings(data)).join(' ') || 'none'}`)
  },
}

/** A quiz that cannot be read is listed with the reason, so that the others still are. */
async function quizLine(data: string, slug: string): Promise<string> {
  try {
    const quiz = await loadQuiz(resolve(data, ...quizPath(slug)), slug)
    return `${slug}\t${quiz.title}${quiz.values ? '\t(randomized)' : ''}`
  } catch (error) {
    return `${slug}\tNOT READ: ${messageOf(error)}`
  }
}
