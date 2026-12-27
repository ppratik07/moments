import { type Arrangement, headingSize, LINE_HEIGHT, PAGE_HEIGHT, PAGE_WIDTH, rowLefts } from "./bookLayouts";
import { type MemorySheet, MOMENT, QUOTE } from "./memoryPages";

// Everything below is written into HTML that the PDF service renders, and much
// of it comes from anonymous contributors.
const ENTITIES: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
const esc = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** Only web images; anything else (file:, data:, javascript:) is dropped. */
const imageSrc = (url: unknown): string =>
  typeof url === "string" && /^https?:\/\//i.test(url) ? esc(url) : "";

/** A CSS value that cannot end the declaration, the rule or the <style> tag. */
const css = (value: unknown, fallback: string): string =>
  (typeof value === "string" || typeof value === "number") &&
  /^[\w\s#%.,()-]+$/.test(String(value)) &&
  !/url\s*\(/i.test(String(value))
    ? String(value)
    : fallback;

type TextComponent = { type: string; value?: string | null };

const TEXT_TYPES = ['paragraph', 'caption', 'heading'];

/** The messages, captions and headings of a page that get printed. */
export function bookTexts<T extends TextComponent>(components: T[]): T[] {
  return components.filter((comp) => {
    const value = TEXT_TYPES.includes(comp.type) ? comp.value?.trim().toLowerCase() : '';
    return !!value && !value.includes('test document') && !value.includes("document doesn't look right");
  });
}

/** Pages without photos or real words are left out of the book. */
export function hasBookContent(page: { components: (TextComponent & { imageUrl?: string | null })[] }): boolean {
  const components = page.components || [];
  if (components.some((comp) => comp.type === 'photo' && comp.imageUrl)) return true;
  // More than 10 characters but only 1 or 2 different ones is not a message.
  return bookTexts(components).some(({ value }) => {
    const text = value!.trim();
    return text.length <= 10 || new Set(text.split('')).size > 2;
  });
}

const box = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) =>
  `position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px;`;

const headingHtml = (value: unknown): string =>
  `<p class="heading" style="font-size: ${headingSize(String(value).trim())}px;">${esc(value)}</p>`;

/** A page in one of the layouts from bookLayouts.ts. */
function arrangedPage(arrangement: Arrangement, photos: any[], message: string): string {
  const images = arrangement.photos.map((place, i) => {
    const src = imageSrc(photos[i]?.imageUrl);
    return src
      ? `<img src="${src}" alt="Contribution photo" style="${box(place)} object-fit: ${place.fit}; border-radius: 4px;">`
      : '';
  });
  const { text } = arrangement;
  const words = text
    ? `<div style="${box(text)} display: flex; flex-direction: column; justify-content: ${text.middle ? 'center' : 'flex-start'}; overflow: hidden;">
        <p class="arranged-text" style="font-size: ${text.size}px; line-height: ${LINE_HEIGHT}; text-align: ${text.align};${text.bold ? ' font-weight: bold; color: #333;' : ''}">${esc(message)}</p>
      </div>`
    : '';
  return `<div class="arranged" style="position: relative; width: ${PAGE_WIDTH}px; height: ${PAGE_HEIGHT}px; flex-shrink: 0;">${images.join('')}${words}</div>`;
}

/** An introduction, timeline or highlights page. */
function memorySheet(sheet: MemorySheet): string {
  const line = (words: string, size: number, style = '') =>
    words ? `<p class="arranged-text" style="font-size: ${size}px; line-height: ${LINE_HEIGHT}; ${style}">${esc(words)}</p>` : '';
  const body =
    sheet.kind === 'introduction'
      ? `<div style="width: ${PAGE_WIDTH - 40}px; margin: 0 auto;">${line(sheet.text, sheet.size)}</div>`
      : sheet.kind === 'timeline'
        ? sheet.moments
            .map(
              ({ when, title, text }) => `
          <div class="moment" style="display: flex; margin-bottom: ${MOMENT.gap}px;">
            <div style="width: ${MOMENT.whenWidth}px; margin-right: ${PAGE_WIDTH - MOMENT.whenWidth - MOMENT.bodyWidth}px; flex-shrink: 0;">
              ${line(when, MOMENT.when, 'font-weight: bold; color: #333;')}
            </div>
            <div style="width: ${MOMENT.bodyWidth}px;">
              ${line(title, MOMENT.title, 'font-weight: bold; color: #333;')}
              ${line(text, MOMENT.text)}
            </div>
          </div>`
            )
            .join('')
        : sheet.quotes
            .map(
              ({ quote, by }) => `
          <div class="highlight" style="width: ${QUOTE.width}px; margin: 0 auto ${QUOTE.gap}px; text-align: center;">
            ${line(`“${quote}”`, QUOTE.quote, 'font-style: italic; color: #333;')}
            ${line(`– ${by}`, QUOTE.by)}
          </div>`
            )
            .join('');
  return `
    <div class="page">
      <div class="memory-sheet" style="width: ${PAGE_WIDTH}px; height: ${PAGE_HEIGHT}px; overflow: hidden;">
        <h2 class="memory-title">${esc(sheet.title)}</h2>
        ${body}
      </div>
    </div>`;
}

export function generateBookHtml(data: {
  projectName: string;
  memorySheets?: { front: MemorySheet[]; back: MemorySheet[] };
  contributions: any[];
  frontCover: {
    title: string;
    imageUrl: string;
    description: string;
    titleStyle: any;
    imageStyle: any;
    descriptionStyle: any;
    containerStyle: any;
    hoverEffects: any;
  } | null;
}): string {
  const { projectName, contributions, frontCover } = data;
  let pageContent = '';

  // Add front cover as the first page
  pageContent += '<div class="page front-cover">';
  if (frontCover) {
    pageContent += `
      <div class="front-cover-container">
        <h1 class="front-cover-title">${esc(frontCover.title)}</h1>
        ${
          imageSrc(frontCover.imageUrl)
            ? `<img 
                 src="${imageSrc(frontCover.imageUrl)}" 
                 alt="Front Cover" 
                 class="front-cover-image" 
               >`
            : ''
        }
        ${
          frontCover.description
            ? `<p class="front-cover-description">${esc(frontCover.description)}</p>`
            : ''
        }
      </div>
    `;
  } else {
    pageContent += `
      <div class="front-cover-container">
        <h1 class="front-cover-title">Memory Lane Book</h1>
      </div>
    `;
  }
  pageContent += '</div>';
  pageContent += (data.memorySheets?.front ?? []).map(memorySheet).join('');

  // Debug contributions data
  //console.log('Contributions:', JSON.stringify(contributions, null, 2));

  // Filter contributions to exclude empty or invalid pages
  const filteredContributions = contributions
    .map((contribution, contribIndex) => {
      if (contribution.excludedFromBook) return null;

      // Filter pages with meaningful content (photos or paragraphs)
      const validPages = contribution.pages.filter((page: any, pageIndex: number) => {
        const hasContent = hasBookContent(page);

        // console.log(
        //   `Contribution ${contribIndex}, Page ${pageIndex} has content: ${hasContent}`,
        // );

        return hasContent;
      });

      if (validPages.length === 0) return null;

      return {
        ...contribution,
        pages: validPages,
      };
    })
    .filter((contribution) => contribution !== null);

  //console.log('Filtered Contributions:', JSON.stringify(filteredContributions, null, 2));

  // Add contribution pages, one per sheet: each is laid out at full page height
  filteredContributions.forEach((contribution: any, contribIndex: number) => {
    contribution.pages.forEach((page: any, pageIndex: number) => {
      //console.log(`Processing page ${pageIndex} of contribution ${contribIndex}:`, page);

      pageContent += `
        <div class="page">
        <div class="contribution">
          <h2 class="contributor-name">Contributed By: ${esc(contribution.contributorName)}</h2>
      `;

      const photos = page.components.filter((comp: any) => comp.type === 'photo' && comp.imageUrl);
      const paragraphs = bookTexts(page.components);

      if (page.arrangement) {
        pageContent += arrangedPage(page.arrangement, photos, page.message) + '</div></div>';
        return;
      }

      if (photos.length === 0 && paragraphs.length > 0) {
        pageContent += `
          <div class="content-container">
            ${paragraphs
              .map((paragraph: any) =>
                paragraph.type === 'heading'
                  ? headingHtml(paragraph.value)
                  : `
              <p class="paragraph">${esc(paragraph.value)}</p>
            `
              )
              .join('')}
          </div>
        `;
      } else if (photos.length > 0) {
        // Group photos into rows of 2
        const rows: any[][] = [];
        for (let i = 0; i < photos.length; i += 2) {
          rows.push(photos.slice(i, i + 2));
        }

        // Calculate the height of each row based on the tallest image in that row
        const rowHeights: number[] = rows.map((row) =>
          Math.max(
            ...row.map((photo: any) => {
              const size = photo.size && typeof photo.size === 'object' ? photo.size : {};
              const maxHeight = 300; // Cap image height to fit within page
              return Math.min(size.height || 180, maxHeight);
            })
          )
        );

        // Rows and paragraphs stack in normal flow; this is the room under the contributor name
        const maxContentHeight = 700;

        pageContent += `
          <div class="content-container relative w-full" style="max-height: ${maxContentHeight}px; overflow: hidden;">
            ${paragraphs
              .filter((text: any) => text.type === 'heading')
              .map((text: any) => headingHtml(text.value))
              .join('')}
            ${rows
              .map((row, rowIdx) => {
                const lefts = rowLefts(
                  row.map((photo: any) => ({
                    w: Math.min(photo.size?.width || 250, 250),
                    wantedX: Number(photo.position?.x_coordinate) || 0,
                  }))
                );
                return `
                <div class="image-row relative" style="height: ${rowHeights[rowIdx]}px; flex-shrink: 0; margin-bottom: 20px;">
                  ${row
                    .map((photo: any, idx: number) => {
                      const size = photo.size && typeof photo.size === 'object' ? photo.size : { width: 250, height: 180 };
                      const position = photo.position && typeof photo.position === 'object' ? photo.position : { x_coordinate: idx * 250, y_coordinate: 0 };

                      // Cap image size to fit within page
                      const maxWidth = 250; // Slightly less than half of 520px usable width
                      const maxHeight = 300; // Cap height to fit within page
                      const finalWidth = Math.min(size.width || 250, maxWidth);
                      const finalHeight = Math.min(size.height || 180, maxHeight);

                      const maxHeightForPosition = rowHeights[rowIdx] - finalHeight;
                      const clampedY = position.y_coordinate
                        ? Math.min(Math.max(position.y_coordinate, 0), maxHeightForPosition)
                        : 0;

                      const inlineStyles = `
                        position: absolute;
                        left: ${lefts[idx]}px;
                        top: ${clampedY}px;
                        width: ${finalWidth}px;
                        height: ${finalHeight}px;
                        box-sizing: border-box;
                        z-index: ${rowIdx * 2 + idx + 1};
                        border-radius: 4px;
                        object-fit: cover;
                        border: 1px solid #ccc; /* Temporary border to debug image visibility */
                      `;

                      return `
                      <img 
                        src="${imageSrc(photo.imageUrl) || 'https://via.placeholder.com/300x200?text=Image+Not+Found'}" 
                        alt="Contribution photo" 
                        class="photo" 
                        style="${inlineStyles}"
                      >
                    `;
                    })
                    .join('')}
                </div>
              `;
              })
              .join('')}

            ${paragraphs
              .filter((text: any) => text.type !== 'heading')
              .map((paragraph: any) => {
                const size = paragraph.size && typeof paragraph.size === 'object' ? paragraph.size : {};
                const paraStyles = `
                  position: relative;
                  width: ${Number(size.width) > 0 ? `${Number(size.width)}px` : '100%'};
                  max-width: 448px;
                  margin-top: 0;
                `;
                return `
                <p class="paragraph" style="${paraStyles}">
                  ${esc(paragraph.value)}
                </p>
              `;
              })
              .join('')}
          </div>
        `;
      }

      if (photos.length === 0 && paragraphs.length === 0) {
        pageContent += `<p class="no-content">No content available</p>`;
      }

      pageContent += '</div></div>';
    });
  });

  pageContent += (data.memorySheets?.back ?? []).map(memorySheet).join('');

  // Add "The End" page as a standalone page
  pageContent += `
    <div class="page">
      <div class="page-cover flex items-center justify-center h-full">
        <h2 class="text-2xl font-bold text-gray-800">The End</h2>
      </div>
    </div>
  `;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${esc(projectName)} - Book Preview</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          margin: 0;
          padding: 0;
          background: #fff;
        }
        .book-container {
          max-width: 600px;
          margin: 0 auto;
          background: #fff;
        }
        .page {
          width: 600px;
          height: 900px;
          padding: 40px;
          box-sizing: border-box;
          background: #fff;
          position: relative;
          page-break-after: always;
        }
        .front-cover {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          position: relative;
          padding: 80px;
          background: #fff;
        }
        .front-cover-container {
          position: relative;
          width: 100%;
          max-width: 440px;
          text-align: center;
          border: 2px dashed #9ca3af;
          padding: 40px;
          box-sizing: border-box;
        }
        .front-cover-title {
          font-size: ${css(frontCover?.titleStyle?.fontSize, '30pt')};
          font-weight: ${css(frontCover?.titleStyle?.fontWeight, 'bold')};
          margin-bottom: ${css(frontCover?.titleStyle?.marginBottom, '60px')};
          margin-top: ${css(frontCover?.titleStyle?.marginTop, '40px')};
          text-align: ${css(frontCover?.titleStyle?.textAlign, 'center')};
          color: #000;
          word-break: break-word;
        }
        .front-cover-image {
          width: ${Number(frontCover?.imageStyle?.width) > 0 ? `${Number(frontCover?.imageStyle?.width)}px` : '280px'};
          height: ${Number(frontCover?.imageStyle?.height) > 0 ? `${Number(frontCover?.imageStyle?.height)}px` : '200px'};
          object-fit: ${css(frontCover?.imageStyle?.objectFit, 'contain')};
          box-shadow: ${css(frontCover?.imageStyle?.shadow, '0 4px 6px rgba(0, 0, 0, 0.1)')};
          margin-bottom: ${css(frontCover?.imageStyle?.marginBottom, '60px')};
          display: block;
          margin-left: auto;
          margin-right: auto;
        }
        .front-cover-description {
          max-width: ${css(frontCover?.descriptionStyle?.maxWidth, '80%')};
          color: ${css(frontCover?.descriptionStyle?.color, '#4b5563')};
          font-size: ${css(frontCover?.descriptionStyle?.fontSize, '13pt')};
          text-align: ${css(frontCover?.descriptionStyle?.textAlign, 'center')};
          margin-top: ${css(frontCover?.descriptionStyle?.marginTop, '40px')};
          font-style: ${css(frontCover?.descriptionStyle?.fontStyle, 'italic')};
          line-height: ${css(frontCover?.descriptionStyle?.lineHeight, '1.5')};
          word-break: break-word;
          margin-left: auto;
          margin-right: auto;
        }
        .contribution {
          margin-bottom: 20px;
          padding-bottom: 20px;
          height: calc(100% - 40px);
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .contributor-name {
          font-size: 16pt;
          font-weight: bold;
          margin-bottom: 20px;
          color: #333;
          text-align: center;
        }
        .content-container {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          width: 100%;
          min-height: 0;
          max-height: 820px;
        }
        .image-row {
          width: 100%;
          position: relative;
        }
        .photo {
          height: auto;
          border-radius: 4px;
        }
        .paragraph {
          font-size: 12pt;
          line-height: 1.5;
          color: #555;
          margin-bottom: 20px;
          max-width: 520px;
          text-align: center;
          white-space: normal;
          word-wrap: break-word;
        }
        .heading {
          margin: 0 0 20px;
          width: 100%;
          flex-shrink: 0;
          font-weight: bold;
          line-height: ${LINE_HEIGHT};
          color: #333;
          text-align: center;
          overflow-wrap: anywhere;
        }
        .memory-title {
          height: 36px;
          margin: 0 0 34px;
          overflow: hidden;
          font-size: 22px;
          line-height: 36px;
          color: #333;
          text-align: center;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .arranged-text {
          margin: 0;
          color: #555;
          white-space: pre-line;
          overflow-wrap: anywhere;
        }
        .no-content {
          font-size: 12pt;
          color: #999;
          text-align: center;
        }
        .page-cover {
          height: 100%;
          background: #f3f4f6;
          border: 2px solid #1f2937;
        }
        @page {
          size: 600px 900px;
          margin: 0;
        }
      </style>
    </head>
    <body>
      <div id="book-container" class="book-container">
        ${pageContent}
      </div>
    </body>
    </html>
  `;
}