export function assetURL(asset, baseURL) {
  if (!baseURL) return asset.src
  return new URL(asset.src, new URL(baseURL, globalThis.document?.baseURI)).href
}
