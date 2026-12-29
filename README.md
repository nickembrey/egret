# Egret

Randomized paper quizzes for an instructor: Egret prints them, reads the scans
and grades them. It runs on the instructor's own computer, and the papers, names
and grades stay there.

```sh
npm ci
npm start -- --help   # build, then list the commands
npm run typecheck
npm test
```

Egret needs Node.js 22.13 or later.

The quizzes and classes in `tests` and `example` are made up. Please put nothing
about a real course or student in this repository or its issues.

The files in `src/praxis` say what a quiz means and how it is graded. They are
copies of files in Praxis, another program of the author's, and have to stay the
same as those.

## Licence

Egret is under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You may
use, change and share it for any noncommercial purpose. Schools, colleges and
other educational institutions may use it. Nobody may sell it. For any other use,
ask the author.

[THIRD-PARTY.md](THIRD-PARTY.md) lists what Egret uses of other people's work.

## Contributing

By sending a change you agree that it is yours to give, that it is under Egret's
licence, and that Nick Embrey may also use it, and let others use it, under any
other terms.
