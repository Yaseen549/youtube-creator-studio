export class ImageProviderNotConfiguredError extends Error {
  constructor(message) {
    super(
      message ||
        'AI thumbnail image generation is not connected yet. Upload a custom JPG or PNG thumbnail instead.'
    );
    this.name = 'ImageProviderNotConfiguredError';
    this.code = 'IMAGE_PROVIDER_NOT_CONFIGURED';
  }
}

export function createNullImageProvider() {
  return {
    id: 'none',
    configured: false,

    async generateThumbnailImage() {
      throw new ImageProviderNotConfiguredError();
    },
  };
}
