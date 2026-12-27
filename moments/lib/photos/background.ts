import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import type { Mask } from './enhance';

let loading: Promise<ImageSegmenter> | null = null;

/** About 11 MB, so it is only downloaded when someone changes a background. */
function segmenter(): Promise<ImageSegmenter> {
  loading ??= import('@mediapipe/tasks-vision')
    .then(({ ImageSegmenter }) =>
      ImageSegmenter.createFromOptions(
        {
          wasmLoaderPath: '/vision/wasm/vision_wasm_internal.js',
          wasmBinaryPath: '/vision/wasm/vision_wasm_internal.wasm',
        },
        {
          baseOptions: { modelAssetPath: '/vision/selfie_segmenter.tflite', delegate: 'CPU' },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        }
      )
    )
    .catch((err) => {
      loading = null; // Allow another try
      throw err;
    });
  return loading;
}

/** Finds the people in a photo, on this device. */
export async function findPeople(photo: HTMLCanvasElement): Promise<Mask> {
  const result = (await segmenter()).segment(photo);
  try {
    const mask = result.confidenceMasks?.at(-1);
    if (!mask) throw new Error('No mask');
    return { data: mask.getAsFloat32Array().slice(), width: mask.width, height: mask.height };
  } finally {
    result.close();
  }
}
