import { assetURL } from './url.js'

async function bitmap(blob) {
  if (globalThis.createImageBitmap) return globalThis.createImageBitmap(blob)
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Provide these adapters to createAssetStore or scenes. The asset store owns the decoded values.
export function createWebLoaders({
  baseURL,
  fetcher = globalThis.fetch,
  decodeImage = bitmap,
  signal,
} = {}) {
  async function read(asset) {
    const response = await fetcher(assetURL(asset, baseURL), { signal })
    if (!response.ok) throw new Error('Asset HTTP ' + response.status + ': ' + asset.src)
    return response
  }
  return {
    text: { load: async (asset) => (await read(asset)).text() },
    json: { load: async (asset) => (await read(asset)).json() },
    image: {
      load: async (asset) => decodeImage(await (await read(asset)).blob()),
      dispose: (image) => image.close?.(),
    },
  }
}
