/** A person at Egret's page: what they press, type and look at, and what they find wrong. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const DESK = { width: 1240, height: 860 }
const PHONE = { width: 390, height: 800 }

export class Visitor {
  said = []
  wrong = 0
  #pictures = 0

  static async arrive(browser, { name, address, pictures }) {
    const context = await browser.newContext({ viewport: DESK, acceptDownloads: true })
    const visitor = new Visitor()
    Object.assign(visitor, { name, address, pictures, context, page: await context.newPage() })
    visitor.page.setDefaultTimeout(15_000)
    visitor.page.on('pageerror', error =>
      visitor.check('the page has no error', false, error.message),
    )
    visitor.page.on('console', message => {
      if (message.type() === 'error') visitor.said.push(`  the browser says: ${message.text()}`)
    })
    return visitor
  }

  /** Does one part of the walk. When it cannot be finished that is said, with a picture, and the
   * walk goes on. */
  async step(name, work) {
    this.said.push(name)
    try {
      await work()
    } catch (error) {
      this.check('can be done', false, error.message.split('\n').slice(0, 6).join(' | '))
      await this.picture(`failed ${name}`)
    }
  }

  check(what, held, more = '') {
    if (held) return
    this.wrong++
    this.said.push(`  WRONG: ${what} ${more}`)
  }

  async picture(name) {
    const number = String(++this.#pictures).padStart(2, '0')
    await this.page.screenshot({
      path: join(this.pictures, `${this.name}-${number}-${name.replace(/\W+/g, '-')}.png`),
    })
  }

  /** Pictures of a screen in light and dark, on a desk and on a phone, where nothing may stick out
   * sideways. */
  async looks(name) {
    await this.picture(name)
    await this.page.emulateMedia({ colorScheme: 'dark' })
    await this.picture(`${name} dark`)
    await this.page.setViewportSize(PHONE)
    await this.page.waitForTimeout(150)
    const over = await this.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    this.check(`${name}: nothing sticks out sideways on a phone`, over <= 0, `${over}px`)
    await this.picture(`${name} dark phone`)
    await this.page.emulateMedia({ colorScheme: 'light' })
    await this.picture(`${name} phone`)
    await this.page.setViewportSize(DESK)
  }

  /** Makes the window this high while `work` goes on. */
  async withHeight(height, work) {
    await this.page.setViewportSize({ ...DESK, height })
    await work()
    await this.page.setViewportSize(DESK)
  }

  button(name, within = this.page) {
    return within.getByRole('button', { name, exact: true })
  }

  link(name) {
    return this.page.getByRole('link', typeof name === 'string' ? { name, exact: true } : { name })
  }

  heading(name) {
    return this.page.getByRole('heading', { name })
  }

  field(label) {
    return this.page.getByLabel(label, { exact: true })
  }

  /** A section of a class, or a folder of quizzes, by its heading. */
  card(name) {
    return this.page
      .locator('.card')
      .filter({ has: this.page.getByRole('heading', { name, exact: true }) })
  }

  /** A file, link or quiz in one of them. */
  thing(name) {
    return this.page.locator('.thing').filter({ hasText: name }).first()
  }

  type(text, delay = 0) {
    return this.page.keyboard.type(text, { delay })
  }

  async press(...keys) {
    for (const key of keys) await this.page.keyboard.press(key)
  }

  /** Waits until the page says that all is saved. */
  async saved() {
    await this.page.waitForTimeout(150)
    await this.page.locator('[role=status]', { hasText: /^Saved$/ }).waitFor()
  }

  /** Presses what opens the browser's window for choosing files, and chooses these. */
  async choose(opener, files) {
    const [chooser] = await Promise.all([this.page.waitForEvent('filechooser'), opener.click()])
    await chooser.setFiles(files)
  }

  /** Drops files, given as [name, text], from outside the browser. */
  async drop(target, files) {
    const dataTransfer = await this.page.evaluateHandle(given => {
      const held = new DataTransfer()
      for (const [name, text] of given) held.items.add(new File([text], name))
      return held
    }, files)
    for (const type of ['dragenter', 'dragover', 'drop']) {
      await target.dispatchEvent(type, { dataTransfer })
    }
  }

  /** The same page in a second tab. */
  async secondTab(address = this.page.url()) {
    const tab = await this.context.newPage()
    await tab.goto(address)
    return tab
  }
}

/** Reads a file of the data folder, as text. */
export const readData = (data, ...path) => readFile(join(data, ...path), 'utf8')

/** Opens the menu of a file, link or quiz. */
export const openMenu = (visitor, thing) =>
  visitor.button('Move, rename or remove', visitor.thing(thing)).click()
