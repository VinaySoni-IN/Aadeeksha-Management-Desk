import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const approved = {
  'icon-192-v21.png': '12924de4f093895e17c4b54aec2c71f509ff074c57cd018b24417b27ec526417',
  'icon-512-v21.png': '659a67d6e9997244160910833c0f2259a28b8abe00e2ce8d54b8aed2cdf9111c',
  'icon-maskable-512-v21.png': 'f484864d9aa9ca1d4637311153fc56eb0d28cbfd06a2bfa4295b52e5bdb371f5',
  'apple-touch-icon-v21.png': '64f1c2878f7ec6c211d03adeb1e12bcfb95fff891040aec62facd5a90b190d5e',
} as const

describe('Approved icon lock', () => {
  it('keeps the approved pixels unchanged and identical for both apps', () => {
    for (const [name, hash] of Object.entries(approved)) {
      for (const file of [name, `student-${name}`]) {
        expect(createHash('sha256').update(readFileSync(`public/${file}`)).digest('hex'), file).toBe(hash)
      }
    }
  })

  it('locks every shipped Android launcher density and adaptive foreground', () => {
    const hashes: Record<string, [string, string]> = {
      mdpi: ['23c49c3675c8ff65062a9286e68e34db6902e4a328a3e6db890dc025bf139f17', 'bf9858bbd47e71cb59204eb9d50ef3d07f874c7a9c4f55f7f19334d223163f42'],
      hdpi: ['ad50e5113050562d4993c1ec60750e9901b7d974314f2adbb3a2ebdd983bab15', 'c10d8e3118796655c0d7e7c74f711680ebb28397f759f35936b85211f9c1afff'],
      xhdpi: ['c01324235dfc128321623038bb1095433d8d242d282abff89fb4b8b05c54c8d6', 'c74d0f36f73594746aec5d6116178bd38541d60b437a3bb353922b0047fc5c77'],
      xxhdpi: ['54109975eeeb1e5a79d9429482af9c785c8cdadb07c9b9e4088227a5e4f48374', 'a5b4f2a0878ec3c18755817417363a181f39aeb64e025801fdb2825270dca23b'],
      xxxhdpi: ['dc427558b56338beaa88865d2b2eb534ef084cd474389a2716d9b0f6ff99d02f', 'a3d02ef4b422efda568de7077c7f873bb09f6b9fb49d71c496eb32f2171a9616'],
    }
    for (const [density, [legacy, foreground]] of Object.entries(hashes)) {
      for (const [file, expected] of [['ic_launcher.png', legacy], ['ic_launcher_round.png', legacy], ['ic_launcher_foreground.png', foreground]]) {
        const path = `android/app/src/main/res/mipmap-${density}/${file}`
        expect(createHash('sha256').update(readFileSync(path)).digest('hex'), path).toBe(expected)
      }
    }
  })

  it('uses the approved artwork for launcher icons, shortcuts and iOS touch icons', () => {
    for (const [file, prefix] of [['public/manifest.webmanifest', ''], ['student-hub/manifest.webmanifest', '../student-']] as const) {
      const manifest = JSON.parse(readFileSync(file, 'utf8'))
      expect(manifest.icons.map((icon: {src: string}) => icon.src)).toEqual([
        `${prefix}icon-192-v21.png`, `${prefix}icon-512-v21.png`, `${prefix}icon-maskable-512-v21.png`,
      ])
      for (const shortcut of manifest.shortcuts) expect(shortcut.icons[0].src).toBe(`${prefix}icon-192-v21.png`)
    }
    expect(readFileSync('index.html', 'utf8')).toContain('./apple-touch-icon-v21.png')
    expect(readFileSync('student-hub/index.html', 'utf8')).toContain('../student-apple-touch-icon-v21.png')
  })
})
