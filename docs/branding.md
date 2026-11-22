# Servus mascot

[All guides](README.md) · [Home](../README.md)

The Servus mascot is an original friendly butler: a blue jacket, warm face and
small orange bow tie. It represents a capable local helper. It does not use
Jenkins artwork. The mascot assets are included under the repository's MIT
license.

The transparent raster master is
[assets/servus-mascot-source.png](assets/servus-mascot-source.png). It is
original AI-assisted artwork. No API key or image-generation service is required
to use Servus or these bundled assets.

`node desktop/build/icons.cjs` derives the following transparent PNGs from that
master, using the existing Sharp build dependency:

- `frontend/public/mascot.png` — 512 px, larger application artwork.
- `frontend/public/mark.png` — 96 px, sidebar and chat avatar source.
- `frontend/public/favicon.png` — 32 px, browser tab.
- `desktop/resources/icon.png` — 512 px, input for desktop packaging.

These are raster assets, not editable vector paths. Desktop installers need
rebuilding before they contain the new icon.

The desktop startup screen and window share the bundled `runtime/icon.png`.
The startup page serves it locally, so the mascot remains visible while the
backend starts or reports a startup error. The native desktop smoke check
verifies that the image loads and unrelated startup resources stay inaccessible.
