// Next's static loader returns { src, width, height } (sometimes under default).
// React Native Web expects a URI source. Native asset IDs and URI sources pass through.
function toImageSource(asset) {
  const candidate = asset?.default ?? asset;
  if (candidate && typeof candidate.src === 'string' && !candidate.uri) {
    const { src, width, height } = candidate;
    return {
      uri: src,
      ...(Number.isFinite(width) && width > 0 ? { width } : {}),
      ...(Number.isFinite(height) && height > 0 ? { height } : {}),
    };
  }
  return asset;
}

module.exports = { toImageSource };
