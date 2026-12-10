# Approved launcher icon

The borderless rounded-square v21 Aadeeksha launcher artwork is approved and is shared by the teacher app and Students-Hub, including their shortcuts. Do not redesign, regenerate with different artwork, add a border, or change its size/shape without explicit owner approval.

The launcher files under `public/*-v21.png` are byte-locked by `tests/iconLock.test.ts`. The iOS touch icon is full bleed so iOS can apply its own mask; maskable and Android adaptive artwork remain full bleed for the operating system's launcher mask. A launcher may choose a different final shape. The browser favicon and in-app sign-in logo are separate assets and are not replaced by this icon.

To regenerate identical files, use `python scripts/render-brand-icons.py` with Pillow and NumPy, and run the icon tests. A deliberate future change requires the owner's approval and a new versioned filename, not an overwrite of a cached v21 file.
