# How Egret is built

This is for someone who is about to read or change Egret's code. It says what happens to a quiz,
where each part of that is, what the words mean, and what must never change.

Egret is one program on the instructor's computer. It keeps everything in one folder of ordinary
files, serves a page to a browser on that computer, and can do most of the same from a command line.
There is no database, no account and no server elsewhere. It uses the internet only to look for
another version of itself, and to fetch and install it.

## From a quiz to a grade

1. **A quiz is written.** It is a folder with up to three files: its text in Markdown, the values
   that differ from paper to paper, and its title. On the page it is written on the paper itself
   ([`ui/designer`](ui/designer)), as a form that [`src/quiz/editor`](src/quiz/editor) makes from the
   files and writes back to them. A quiz with something the form cannot hold is edited as the text of
   its files. [`src/quiz/parse.ts`](src/quiz/parse.ts) makes a quiz of the files, and refuses one that
   Praxis would refuse. Whether everything in it can be printed is known only when it is laid out.
2. **Papers are made.** [`createPrinting`](src/printing/create.ts) gives the printing a code of four
   characters, draws each paper's values, and composes what stands on each paper.
   [`renderPapers`](src/paper/render.ts) lays them out as one PDF file and says where every answer box
   is. The printing keeps those places, the values, and a copy of the quiz, so changing the quiz later
   changes no paper.
3. **A scan is read.** [`readScan`](src/scan/read-scan.ts) opens each page as a gray picture.
   [`locatePage`](src/scan/find-page.ts) finds the QR code, which names the printing, the paper and the
   page, and the four corner marks, which say how the page lies. With that,
   [`readAnswers`](src/scan/read-boxes.ts) finds each box and reads it: a row of cells as a number
   ([`cells.ts`](src/scan/cells.ts)), or the boxes beside the choices as ticks
   ([`tick-boxes.ts`](src/scan/tick-boxes.ts)). The readings go into the printing's results.
4. **Answers are graded.** Grades are not kept. [`gradePrinting`](src/grades/grade-paper.ts) works them
   out each time from the paper's values, the readings and what the instructor said.
   [`gradeAnswer`](src/grades/grade-answer.ts) decides whether a reading is sure enough to be graded
   without the instructor, and [`sureness.ts`](src/grades/sureness.ts) how sure that is. The right
   answer on a paper is worked out from its values by [`materialize`](src/quiz/values.ts), and
   whether what was written is right is for Praxis's own grader, in `src/praxis`, to say.
5. **The instructor checks.** What was not read surely waits on the printing's screen. What the
   instructor says a box holds ([`saveCorrections`](src/grades/corrections.ts)) stands over the reading,
   and both are kept. Names are read too, but only suggested: a paper has no name until the instructor
   sets it.
6. **The grades leave.** [`gradesFile`](src/grades/grades-file.ts) writes them for a spreadsheet.

How a printing is graded can still be changed after it was printed
([`changeGrading`](src/printing/change-grading.ts)). The change is a line in the printing's history.
The papers, their values and the copy of the quiz stay as they were.

## The folders of `src`

They stand in the order of a quiz's life. Each may use only those before it, which the linter checks.

| Folder | What is in it |
| --- | --- |
| `shared` | Errors, work done in turn, fingerprints, sums of points, wording, zip files |
| `storage` | The data folder: every name in it, and how it is written safely |
| `praxis` | What a quiz means and how it is graded. These are copies: see below |
| `quiz` | A quiz, its values and its questions, and the blocks a paper is made of |
| `quiz/editor` | The form a quiz is edited as |
| `paper` | Measurements, fonts, drawing and page breaks: from blocks to a PDF file |
| `printing` | Papers made together: their record, their history, and changing how they are graded |
| `scan` | From a scanned file to readings |
| `grades` | Results, corrections, grades and the grades file |
| `names` | The list of students, the name reader and its suggestions |
| `course` | The outline, its files, and the store of quizzes |
| `update` | The starter, the versions of Egret on this computer, and fetching another |
| `web` | The server. [`routes.ts`](src/web/routes.ts) lists what the page can ask for, and [`server.ts`](src/web/server.ts) refuses what any other web site asks |
| `commands` | A file for each command, and [`index.ts`](src/commands/index.ts), which lists them |

One file is an exception: taking in a scan records what was read, so `scan/read-scan.ts` uses
`grades/results.ts`. The starter is held to more than the order: it uses nothing but
`update/versions.ts`.

Two programs are built. `src/egret.ts` is the starter, which is what a person runs. It starts
`src/program.ts` of the version in use, which does what was asked. The command `back`, which returns
to the version used before, is the starter's own, so that it works whatever version is chosen.

## The page

[`ui/page.ts`](ui/page.ts) names the screens, and [`ui/navigation.ts`](ui/navigation.ts) shows the one
the address asks for. Each screen has a folder: `course`, `quiz`, `scans`, `printing`, `students` and
`version`. The quiz designer has its own, `designer`. What changes and belongs to no one screen is in
[`ui/memory.ts`](ui/memory.ts).

There is no framework. Elements are made by the function `h` in
[`ui/shared/element.ts`](ui/shared/element.ts), and Egret is asked through
[`ui/shared/server.ts`](ui/shared/server.ts). The page uses the server's own types for what it gets.
The designer alone is built on a library, [ProseMirror](https://prosemirror.net), which keeps a
document while somebody types in it. Its guide is worth reading before the designer is changed.

`example` makes a public example: the same program and page, whole in a visitor's browser, with a
folder in the tab's memory in place of a disk. It does not read names, and has no other versions.

## Words

| Word | Meaning |
| --- | --- |
| quiz | What the instructor writes |
| value | A number or a word that each paper draws for itself |
| printing | Papers made together, under one code |
| paper | One student's copy, with a number |
| page | One side of one paper |
| box | A printed outline to write in: for a name, for one character of a number, or for a tick |
| cell | One of the boxes in a row that takes a number, a character to each |
| mark | A patch of ink found on a scan. The four *corner marks* are printed, and say how a page lies |
| reading | What Egret took a box to say, and how surely |
| correction | What the instructor says a box holds |
| change of grading | New answers, tolerances, points or formulas for papers already printed |
| materialize | Praxis's word: to put a paper's values into its quiz, and work out its right answers |
| fingerprint | What stands for a thing as a screen read it, and is another once the thing has changed |

## The data folder

[`src/storage/paths.ts`](src/storage/paths.ts) is the only place in the program where these names
are written.

```
folder.json            only if a later Egret must be used: which one. None has needed it yet
course.json            the outline: units, classes, and what each class has
course/                the classes' files, as they were added
quizzes/<quiz>/        lesson.md, written-quiz-values.json, meta.json
printings/<code>/
  printing.json        the papers: their values, and where their boxes are
  sources/<quiz>/      the quiz as it was printed
  papers.pdf           what to print
  results.json         readings, corrections and names, as they stand now
  history.jsonl        everything that happened, a line each, only ever added to
  crops/<paper>/       a picture of the name and of each answer, cut from the scan
scans/                 every scanned file as it was given, and the pages Egret could not make out
roster.txt             the students, one on each line
Removed/               what was taken out of the course, instead of deleting it
```

A file that is written again is written beside its place and then moved into it, so it is always
whole. The history is only added to, and the pictures can be cut from the scans again. No write
follows a link out of the folder (`safePath`). When a screen saves the outline, a quiz, the list of
students or what a paper says, it sends the fingerprint of what it read, and is refused if that has
changed since.

## What must stay as it is

- **`src/praxis`** is copied from Praxis, another program, and stays the same to the byte. If something
  there is hard to read, the place to change it is Praxis. The rules below do not apply to it.
- **What an older Egret needs of a newer one.** To update, the version in use fetches the newer one,
  runs `npm ci` and `npm run build` in it, and then the command `check` of its `dist/program.mjs`; the
  package must be called `egret`. The starter first installed is never replaced, and starts every later
  version: it runs `dist/program.mjs` with what the person asked, adding `--port` after a switch, and
  waits for the messages `open`, `switch` and `failed`.
- **What is on disk.** Papers already printed carry page codes beginning `PL1:`, and folders already made
  hold `praxis-lite-printing/v1`, `praxis-lite-results/v1` and `egret-course/v1`. The odd name
  `praxis-lite` stays, since those files are already on instructors' disks.
- **How handwriting is read.** The networks ([`models`](models/README.md)) were measured as they are
  now. A change that gives one box another reading, or another confidence, needs measuring again. The
  inner loop of [`digit-networks.ts`](src/scan/digit-networks.ts), where most of the reader's time is
  spent, is written out by hand for speed.
- **`main` always works.** An installed Egret can be updated to the newest commit of any branch here,
  and `main` is the one most people choose.

## How this code is written

A formatter and a linter check what a tool can check in the program, the page and the tests: functions
of at most 50 lines, files of at most 300 (the styles aside), lines of at most 100 characters unless a
long text is in them, one statement to a line, no `? :` inside another, no name used again for
something else in its own scope, and nothing exported that no other file uses. Their packages are kept
in `tools`, so that installing Egret does not install them:

```sh
npm ci --prefix tools
npm run lint --prefix tools      # checks every rule
npm run format --prefix tools    # lays the code out
```

The rest is for a person to judge:

1. A file has one subject, and its first comment says which.
2. A function does one thing, and its name says what it does (`keepScanFile`) or what it gives
   (`expectedAnswer`). What is true or false reads as a question: `isBlankPage`.
3. A name says what the thing is: `question`, not `q`. One thing has one name everywhere, from the list
   above.
4. A comment says why, in one to three sentences, beside what it is about. What the code does should be
   clear from the code.
5. A number that somebody chose has a name, or is alone in a function whose name says what it decides,
   and has its reason beside it.
6. Something that is wrong is said, in words an instructor understands. Nothing is guessed, tried again
   or left out in silence.

## Checking a change

- `npm test` runs every test. `npm test -- grades` runs those with that word in their path. Tests lie in
  folders named after those of `src`, with those of the quiz designer in `tests/designer`, those of the
  example in `tests/example`, and what they share in `tests/support`.
- `npm run typecheck` checks the program, the page, the example and the tests.
- `node tools/record/record.mjs <a built Egret> <a new folder>` takes a made-up course through every
  command and address but those that fetch another version or go back to one, and writes down what
  comes out. Recordings made before and after a change that should change nothing are the same: compare
  them with `diff -r`.
- `node tools/walk/walk.mjs` opens the page in a real browser and does what an instructor would. It
  needs `npm run build`, `npm ci --prefix tools` and Playwright's Chromium first.
