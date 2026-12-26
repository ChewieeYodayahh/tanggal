# REA: how Canva's background remover behaves

A black-box study of public pages, made on 26 December 2026. No Canva code, model, artwork or wording was used, and nothing was decompiled.

Canva bought Kaleido, the maker of remove.bg and Unscreen, in February 2021.

| What Canva does | Tanggal |
|---|---|
| Removes the background right after upload | Same, right after the file is dropped |
| Shows the result against the original | Draggable compare handle |
| Erase and Restore brushes with a size control and undo | Same, on the full-size picture |
| Transparent PNG | Same |
| Many photos at once | File strip and Save all |
| Video from the paid editor, reported as under 90 seconds | No length limit |
| Photos under 9 MB, reduced to 10 megapixels | No size limit set by the app |
| Uploads to a server, account needed | Runs on the PC, no account |
| AI-generated backgrounds, templates, brand kits | Left out |

Sources: canva.com/features/background-remover, canva.com/help/background-remover, canva.com/learn/background-remover, techcrunch.com. The 90-second figure comes from a third-party guide (thimpress.com), so check it before using it in marketing.

## What was chosen to match it
- **Photos, and videos of anything:** IS-Net general use (Apache-2.0), run at 1024 x 1024. Edge colors are then cleaned so the old background does not show as a fringe.
- **Videos of people:** Robust Video Matting (GPL-3.0). It remembers earlier frames, so edges stay steady.
- **Tried and dropped:** BiRefNet lite ran out of memory on an 8 GB machine.
