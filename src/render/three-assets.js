import { assetURL } from '../h5/url.js'

// A glTF can share materials, textures, skeletons and bitmap sources between its scenes.
function releaseGLTF(gltf) {
  const resources = new Set(),
    bitmaps = new Set()
  function texture(value) {
    if (!value?.isTexture) return
    resources.add(value)
    if (value.image?.close) bitmaps.add(value.image)
  }
  function material(value) {
    if (!value || resources.has(value)) return
    resources.add(value)
    for (const map of Object.values(value)) texture(map)
    for (const uniform of Object.values(value.uniforms ?? {})) texture(uniform?.value)
  }
  for (const root of gltf.scenes?.length ? gltf.scenes : [gltf.scene]) {
    root.traverse((object) => {
      if (object.geometry) resources.add(object.geometry)
      if (object.skeleton) resources.add(object.skeleton)
      if (object.isInstancedMesh) resources.add(object)
      if (Array.isArray(object.material)) object.material.forEach(material)
      else material(object.material)
    })
  }
  for (const resource of resources) resource.dispose()
  for (const bitmap of bitmaps) bitmap.close()
}

export function createThreeLoaders({ baseURL, glbLoader, textureLoader } = {}) {
  return {
    glb: {
      async load(asset) {
        const url = assetURL(asset, baseURL)
        if (!glbLoader) {
          const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
          // Multiple assets may have started loading during the import.
          glbLoader ??= new GLTFLoader()
        }
        return glbLoader.loadAsync(url)
      },
      dispose: releaseGLTF,
    },
    texture: {
      async load(asset) {
        const url = assetURL(asset, baseURL)
        if (!textureLoader) {
          // Import the small shared export set, not the entire Three.js namespace.
          const { TextureLoader } = await import('./three-objects.js')
          textureLoader ??= new TextureLoader()
        }
        return textureLoader.loadAsync(url)
      },
      dispose: (value) => value.dispose(),
    },
  }
}
