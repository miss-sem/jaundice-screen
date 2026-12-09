# Raw data

The original, unprocessed dataset images. **Image files are git-ignored**: only this README and
the empty class folders are committed.

```
raw/
├── jaundice/   # photos of newborns with jaundice
└── normal/     # photos of newborns without jaundice
```

## Source
| | |
|---|---|
| Dataset | _name_ |
| Link | _Kaggle / paper link_ |
| Licence | _licence and any usage conditions_ |
| Images | _jaundice: n, normal: n_ |

## How to get it
1. Download the dataset from the link above.
2. Put the jaundice photos in `jaundice/` and the normal photos in `normal/`.
3. On Kaggle, attach the dataset to the notebook instead; the notebooks read it from `/kaggle/input/…`.

## Notes
- Most photos are whole-baby NICU scenes (sheets, tubes, nappies, incubator walls), not skin
  close-ups. That is why preprocessing crops to the skin first.
- Split training, validation and test sets **by baby**, not by photo, so near-duplicate photos of
  the same baby never appear in two sets.
- These are photos of real infants: do not upload them anywhere else or commit them.
