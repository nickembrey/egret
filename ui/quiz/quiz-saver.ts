/** Saves a quiz by itself, a moment after it was changed. */
import type { QuizForEditor } from '../../src/course/quiz-list'
import { messageOf } from '../../src/shared/errors'
import { h } from '../shared/element'
import { isOutdated, send } from '../shared/server'
import { type Draft, draftToSend } from './draft'

const SOON = 600

/** Changes are saved one after another, each with the fingerprint that the one before it left; what
 * is typed while one is being saved is saved next. After a quiz was changed elsewhere nothing more
 * is saved from here. */
export class QuizSaver {
  /** Says how far the saving is. */
  readonly status = h('span', { class: 'quiet', role: 'status' })
  /** The quiz as it was last read or saved. */
  quiz: QuizForEditor
  /** Whether the quiz was changed elsewhere since it was opened here. */
  isStopped = false
  readonly #address: string
  readonly #draft: Draft
  readonly #whenStopped: () => void
  #isChanged = false
  #saving: Promise<void> | null = null
  #waiting: ReturnType<typeof setTimeout> | undefined

  constructor(address: string, quiz: QuizForEditor, draft: Draft, whenStopped: () => void) {
    this.#address = address
    this.quiz = quiz
    this.#draft = draft
    this.#whenStopped = whenStopped
  }

  isUnsaved(): boolean {
    return this.#isChanged || this.#saving !== null
  }

  /** Saves what was changed soon, and calls `then` as that begins. */
  changed(then: () => void): void {
    this.#isChanged = true
    if (!this.isStopped) this.#say('Not saved yet')
    clearTimeout(this.#waiting)
    this.#waiting = setTimeout(() => {
      this.saveQuietly()
      then()
    }, SOON)
  }

  /** Saves what was changed now, and is done once all of it is saved. */
  async save(): Promise<void> {
    clearTimeout(this.#waiting)
    if (this.isStopped) {
      throw new Error(
        'What is shown here is not saved, since the quiz was changed elsewhere. Show it as it is now first.',
      )
    }
    if (this.#isChanged) this.#saving ??= this.#saveAll()
    await this.#saving
  }

  /** Saves what was changed now. When it cannot, `status` says so. */
  saveQuietly(): void {
    this.save().catch(() => {})
  }

  /** Puts other files in the place of the quiz's own. */
  async replaceWith({ lesson, values, meta }: QuizForEditor): Promise<void> {
    await send(this.#address, { fingerprint: this.quiz.fingerprint, lesson, values, meta })
  }

  async #saveAll(): Promise<void> {
    try {
      while (this.#isChanged) {
        this.#isChanged = false
        this.#say('Saving…')
        await this.#saveOnce()
        if (!this.#isChanged) this.#say('Saved', 'good')
      }
    } catch (error) {
      this.#isChanged = true
      this.#say(`Not saved: ${messageOf(error)}`, 'error')
      throw error
    } finally {
      this.#saving = null
    }
  }

  async #saveOnce(): Promise<void> {
    const change = { fingerprint: this.quiz.fingerprint, ...draftToSend(this.#draft) }
    try {
      this.quiz = await send<QuizForEditor>(this.#address, change)
    } catch (error) {
      if (isOutdated(error)) {
        this.isStopped = true
        this.#whenStopped()
      }
      throw error
    }
  }

  #say(text: string, how = 'quiet'): void {
    this.status.className = how
    this.status.textContent = text
  }
}
