# Other people's work in Egret

Egret's licence does not cover what is listed here. Each keeps its own.

## Data the digit reader learned from

`models/digit-reader.bin` was trained for Egret on these sets, changed to fit the
reader. The sets themselves are not in this repository.

| Set | By | Licence |
| --- | --- | --- |
| [QMNIST](https://github.com/facebookresearch/qmnist), from NIST Special Database 19 | Facebook, Inc. and its affiliates | BSD-style |
| [numbers](https://github.com/kensanata/numbers), set 1 | kensanata and the writers | CC0 1.0 |
| [Pen-Based Recognition of Handwritten Digits](https://doi.org/10.24432/C5MG6K) | E. Alpaydin and F. Alimoglu | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [UJI Pen Characters (Version 2)](https://archive.ics.uci.edu/dataset/177) | D. Llorens, F. Prat, A. Marzal, J. M. Vilar and others | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Optical Recognition of Handwritten Digits](https://archive.ics.uci.edu/dataset/80) | E. Alpaydin and C. Kaynak | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Semeion Handwritten Digit](https://archive.ics.uci.edu/dataset/178) | Semeion Research Center of Sciences of Communication, Rome, and Tattile, Mairano | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

## The name reader

`models/name-reader` holds PaddlePaddle's
[PP-OCRv6 medium recognizer](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx),
unchanged, under [Apache-2.0](models/name-reader/LICENSE).

## Packages

`npm ci` installs the packages that `package-lock.json` names, with the licence
each declares. The papers are set in the DejaVu fonts, which one of them brings
with its licence.
