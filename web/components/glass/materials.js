const darkField = {
  tintColor: '#343437',
  tint: 0.88,
  borderColor: '#ffffff',
  borderAlpha: 0.18,
  outlineAlpha: 0.08,
};

export const searchGlass = {
  tint: 0.84,
  blur: 12,
  optics: {
    shadow: 0.66,
    shadowSoftness: 2.4,
    shadowOffset: 0.94,
    rim: 0.75,
    refraction: 0.85,
    saturation: 1.6,
    dark: darkField,
  },
};

export const formGlass = {
  tint: 0.86,
  blur: 8,
  optics: {
    shadow: 0.4,
    shadowSoftness: 1.5,
    shadowOffset: 0.7,
    rim: 0.55,
    refraction: 0.55,
    saturation: 1.3,
    dark: darkField,
  },
};

export const overlayGlass = {
  tint: 0.86,
  blur: 18,
  optics: {
    frostMix: 1,
    refraction: 0.65,
    saturation: 1.35,
    light: 0.55,
    cursorLight: false,
    dark: { ...darkField, tintColor: '#28282b', tint: 0.91 },
  },
};

export const dockGlass = {
  tint: 0.7,
  blur: 14,
  optics: {
    saturation: 1.6,
    refraction: 0.85,
    light: 0.8,
    outlineAlpha: 0.09,
    shadow: 0.92,
    shadowOffset: 0.48,
    shadowSoftness: 1.65,
    dark: { ...darkField, tintColor: '#27272a', tint: 0.8 },
  },
};

export const selectionOptics = {
  shadow: 0,
  light: 0.48,
  rim: 0.55,
  cursorLight: false,
};

export const labelOptics = { shadow: 0, light: 0.25, cursorLight: false };
