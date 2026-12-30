# The two readers' models

Both are fixed data. Nothing in this repository builds or refreshes them.
[THIRD-PARTY.md](../THIRD-PARTY.md) has the licences.

## The digit reader

`digit-reader.bin` holds six convolutional networks of 449,371 numbers each (5,392,584 bytes, SHA-256
`e0254c86661a316197c8f420c9a496a4151caae79005ebd7e39643576e8b1434`). `src/scan/digit-networks.ts` says
how the file is laid out. They were trained for Egret in November 2026 on:

- handwritten digits of the NIST Special Database 19 as QMNIST prepares them: QMNIST's reconstruction of
  the 60,000 MNIST training digits, and the digits of 1,231 further NIST writers;
- the scanned digits of ten writers of kensanata/numbers, set 1;
- the pen traces of 27 writers of the UCI set "Pen-Based Recognition of Handwritten Digits";
- the pen traces of the 40 training writers of "UJI Pen Characters (Version 2)";
- the 32x32 bitmaps of the 30 training writers of the UCI set "Optical Recognition of Handwritten Digits";
- the "Semeion Handwritten Digit" set;
- digits drawn by program in forms the first set misread: ones with a flag, sevens with a bar, fours open,
  closed and in two strokes.

No writer of a training digit wrote any digit the reader was calibrated or tested on, where the set names
its writers. No digit of a set whose licence forbids commercial use trained these networks. They are
Egret's own work, under Egret's licence; the licences in THIRD-PARTY.md are those of the data they learned
from. The author keeps a record of how they were made and measured.

## The name reader

`name-reader` is PaddleOCR's PP-OCRv6 medium text-line recognizer, as PaddlePaddle publishes it for ONNX,
unchanged: https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx at revision
`50c7eacafc52fa7bcf4194e8cd08e46f8558504b`. It has two files:

- `inference.onnx`, the model (76,554,979 bytes, SHA-256
  `9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba`);
- `inference.yml`, its own description (150,580 bytes, SHA-256
  `991b700facf5b50a7de193468207d5f4255b538dde0d312ae3b7c7a9b6873129`): how a picture is prepared and which
  character each output stands for.
