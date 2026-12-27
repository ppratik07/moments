/** Reads the date a JPEG was taken from its EXIF data; null if there is none. */
export function exifDate(buffer: ArrayBuffer): Date | null {
  try {
    const view = new DataView(buffer);
    if (view.getUint16(0) !== 0xffd8) return null;
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      if (marker >> 8 !== 0xff || marker === 0xffda) return null;
      // "Exif\0\0" inside an APP1 segment
      if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) {
        return dateFromTiff(view, offset + 10);
      }
      offset += 2 + view.getUint16(offset + 2);
    }
  } catch {
    // Damaged data reads past the end of the file.
  }
  return null;
}

function dateFromTiff(view: DataView, start: number): Date | null {
  const little = view.getUint16(start) === 0x4949;
  const u16 = (at: number) => view.getUint16(start + at, little);
  const u32 = (at: number) => view.getUint32(start + at, little);

  const readTags = (directory: number) => {
    const tags = new Map<number, number>();
    for (let i = 0; i < u16(directory); i++) {
      const entry = directory + 2 + i * 12;
      tags.set(u16(entry), u32(entry + 8));
    }
    return tags;
  };
  const readDate = (at: number | undefined) => {
    if (at === undefined) return null;
    let text = '';
    for (let i = 0; i < 19; i++) text += String.fromCharCode(view.getUint8(start + at + i));
    const match = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(text);
    if (!match) return null;
    const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
    // Cameras without a clock write zeros.
    if (year < 1900 || !month || !day) return null;
    return new Date(year, month - 1, day, hour, minute, second);
  };

  const main = readTags(u32(4));
  const exifAt = main.get(0x8769);
  const exif = exifAt === undefined ? new Map<number, number>() : readTags(exifAt);
  // Taken, digitised, then last changed
  return readDate(exif.get(0x9003)) ?? readDate(exif.get(0x9004)) ?? readDate(main.get(0x0132));
}
