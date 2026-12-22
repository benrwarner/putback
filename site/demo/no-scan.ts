/** The demo takes no photos, so it leaves the 1 MB label reader out. */
export const prepareZXingModule = () => {};
export const readBarcodes = () => Promise.reject(new Error('Reading photos is not part of the demo. Type a part number instead.'));
export default '';
