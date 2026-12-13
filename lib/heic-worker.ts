// HEIC 사진을 브라우저 안에서 푼다. 화면이 멈추지 않게 따로 도는 일꾼(워커)에서 돈다.
// 사진은 이 브라우저 밖으로 나가지 않는다. (지킬 것 1)

import createLibheif, { type Libheif } from "libheif-js/libheif-wasm/libheif-bundle.mjs";

export type HeicRequest = {
  id: number;
  /** small: 목록에 쓸 작은 그림, full: 크게 볼 그림 */
  kind: "small" | "full";
  buffer: ArrayBuffer;
  /** 긴 변을 이 크기 이하로 줄인다 */
  maxSize: number;
};

export type HeicReply =
  | {
      id: number;
      ok: true;
      kind: "small";
      /** 사진의 원래 크기 */
      width: number;
      height: number;
      pixels: ArrayBuffer;
      pixelWidth: number;
      pixelHeight: number;
    }
  | { id: number; ok: true; kind: "full"; blob: Blob }
  | { id: number; ok: false };

const COLORSPACE_RGB = 1;
const CHROMA_RGBA = 11;
const CHANNEL_INTERLEAVED = 10;
/** 파일 안에 든 작은 그림이 이보다 작으면 쓰지 않고 전체를 푼다. */
const MIN_EMBEDDED = 200;

type Pixels = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };

let loading: Promise<Libheif> | null = null;
function load(): Promise<Libheif> {
  loading ??= Promise.resolve(createLibheif());
  return loading;
}

function readNumber(lib: Libheif, at: number): number {
  const heap = lib.HEAPU8;
  return new DataView(heap.buffer, heap.byteOffset).getUint32(at, true);
}

/** 그림 하나를 풀어 점들의 색을 꺼낸다. 돌려 찍은 사진은 바로 세워서 나온다. */
function decode(lib: Libheif, handle: number, scratch: number): Pixels {
  lib._heif_decode_image(scratch, handle, scratch + 16, COLORSPACE_RGB, CHROMA_RGBA, 0);
  if (readNumber(lib, scratch) !== 0) throw new Error("HEIC를 풀지 못했어요");
  const image = readNumber(lib, scratch + 16);
  try {
    const width = lib._heif_image_get_width(image, CHANNEL_INTERLEAVED);
    const height = lib._heif_image_get_height(image, CHANNEL_INTERLEAVED);
    const plane = lib._heif_image_get_plane_readonly(image, CHANNEL_INTERLEAVED, scratch + 20);
    const stride = readNumber(lib, scratch + 20);
    if (!plane || width <= 0 || height <= 0) throw new Error("HEIC 그림이 비어 있어요");
    const data = new Uint8ClampedArray(width * height * 4);
    const heap = lib.HEAPU8;
    for (let y = 0; y < height; y += 1) {
      const from = plane + y * stride;
      data.set(heap.subarray(from, from + width * 4), y * width * 4);
    }
    return { data, width, height };
  } finally {
    lib._heif_image_release(image);
  }
}

/** 파일 안에 미리 들어 있는 작은 그림을 푼다. 없거나 쓸 수 없으면 null. */
function decodeEmbedded(lib: Libheif, handle: number, scratch: number): Pixels | null {
  if (lib._heif_image_handle_get_number_of_thumbnails(handle) < 1) return null;
  if (lib._heif_image_handle_get_list_of_thumbnail_IDs(handle, scratch + 24, 1) < 1) return null;
  const id = readNumber(lib, scratch + 24);
  lib._heif_image_handle_get_thumbnail(scratch, handle, id, scratch + 28);
  if (readNumber(lib, scratch) !== 0) return null;
  const small = readNumber(lib, scratch + 28);
  try {
    const width = lib._heif_image_handle_get_width(small);
    const height = lib._heif_image_handle_get_height(small);
    if (Math.max(width, height) < MIN_EMBEDDED) return null;
    const fullWidth = lib._heif_image_handle_get_width(handle);
    const fullHeight = lib._heif_image_handle_get_height(handle);
    // 가로세로 비율이 원래 사진과 다르면 잘린 그림이라 쓰지 않는다.
    if (Math.abs(width / height - fullWidth / fullHeight) > 0.05) return null;
    return decode(lib, small, scratch);
  } catch {
    return null;
  } finally {
    lib._heif_image_handle_release(small);
  }
}

function shrink(pixels: Pixels, maxSize: number): OffscreenCanvas {
  const full = new OffscreenCanvas(pixels.width, pixels.height);
  const fullContext = full.getContext("2d");
  if (!fullContext) throw new Error("canvas를 쓸 수 없어요");
  fullContext.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
  const scale = Math.min(1, maxSize / Math.max(pixels.width, pixels.height));
  if (scale === 1) return full;
  const small = new OffscreenCanvas(
    Math.max(1, Math.round(pixels.width * scale)),
    Math.max(1, Math.round(pixels.height * scale)),
  );
  const context = small.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas를 쓸 수 없어요");
  context.imageSmoothingQuality = "high";
  context.drawImage(full, 0, 0, small.width, small.height);
  return small;
}

async function handle(request: HeicRequest): Promise<{ reply: HeicReply; transfer: Transferable[] }> {
  const lib = await load();
  const bytes = new Uint8Array(request.buffer);
  const file = lib._malloc(bytes.length);
  const scratch = lib._malloc(64);
  const context = lib._heif_context_alloc();
  let main = 0;
  try {
    lib.HEAPU8.set(bytes, file);
    lib._heif_context_read_from_memory_without_copy(scratch, context, file, bytes.length, 0);
    if (readNumber(lib, scratch) !== 0) throw new Error("HEIC 파일을 읽지 못했어요");
    lib._heif_context_get_primary_image_handle(scratch, context, scratch + 16);
    if (readNumber(lib, scratch) !== 0) throw new Error("HEIC 안에 사진이 없어요");
    main = readNumber(lib, scratch + 16);
    const width = lib._heif_image_handle_get_width(main);
    const height = lib._heif_image_handle_get_height(main);

    if (request.kind === "small") {
      let pixels = decodeEmbedded(lib, main, scratch);
      if (!pixels || Math.max(pixels.width, pixels.height) > request.maxSize) {
        const canvas = shrink(pixels ?? decode(lib, main, scratch), request.maxSize);
        const context2d = canvas.getContext("2d", { willReadFrequently: true });
        if (!context2d) throw new Error("canvas를 쓸 수 없어요");
        const image = context2d.getImageData(0, 0, canvas.width, canvas.height);
        pixels = { data: image.data as Uint8ClampedArray<ArrayBuffer>, width: image.width, height: image.height };
      }
      return {
        reply: {
          id: request.id,
          ok: true,
          kind: "small",
          width,
          height,
          pixels: pixels.data.buffer,
          pixelWidth: pixels.width,
          pixelHeight: pixels.height,
        },
        transfer: [pixels.data.buffer],
      };
    }

    const canvas = shrink(decode(lib, main, scratch), request.maxSize);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    return { reply: { id: request.id, ok: true, kind: "full", blob }, transfer: [] };
  } finally {
    if (main) lib._heif_image_handle_release(main);
    lib._heif_context_free(context);
    lib._free(scratch);
    lib._free(file);
  }
}

// 한 번에 한 장씩 차례로 푼다. 여러 장을 함께 풀면 폰에서 메모리가 모자랄 수 있다.
let queue: Promise<void> = Promise.resolve();
addEventListener("message", (event: MessageEvent<HeicRequest>) => {
  const request = event.data;
  queue = queue.then(async () => {
    try {
      const { reply, transfer } = await handle(request);
      postMessage(reply, { transfer });
    } catch {
      const failed: HeicReply = { id: request.id, ok: false };
      postMessage(failed);
    }
  });
});
