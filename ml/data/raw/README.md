# Raw data

The original, unprocessed dataset images, committed to this private repo.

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

## Adding images
Put the jaundice photos in `jaundice/` and the normal photos in `normal/`, then commit and push
them on a branch like any other change. On Kaggle, the notebooks can read them from a clone of
this repo or from the attached Kaggle dataset under `/kaggle/input/…`.

## Notes
- Most photos are whole-baby NICU scenes (sheets, tubes, nappies, incubator walls), not skin
  close-ups. That is why preprocessing crops to the skin first.
- Split training, validation and test sets **by baby**, not by photo, so near-duplicate photos of
  the same baby never appear in two sets.
- These are photos of real infants. They are in git only because this repo is **private**:
  do not make the repo public or share the images outside the team. Git keeps every committed
  file in its history, so making the repo public later would expose them even if deleted.
