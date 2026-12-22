/**
 * DIGIKEY_DETAILS: field names from DigiKey's own OpenAPI file for Product Information V4 (developer.digikey.com, ProductDetails, read
 * 2026-12-21); the product is the sandbox example for ECA-1VHG102 in gist.github.com/mofosyne/e15bb122024ff97ecc707dac68ab92b5,
 * without its empty fields. The second variation is SYNTHETIC, to test the choice between cut tape and reel.
 */
export const DIGIKEY_DETAILS = {
  SearchLocaleUsed: { Site: 'CA', Language: 'en', Currency: 'CAD' },
  Product: {
    Description: { ProductDescription: 'CAP ALUM 1000UF 20% 35V RADIAL', DetailedDescription: 'Aluminum Electrolytic Capacitors Radial, Can 2000 Hrs @ 105°C' },
    Manufacturer: { Id: 10, Name: 'Panasonic Electronic Components' }, ManufacturerProductNumber: 'ECA-1VHG102', UnitPrice: 1.03, ProductUrl: null, DatasheetUrl: null, PhotoUrl: null,
    ProductVariations: [
      { DigiKeyProductNumber: 'P5555TR-ND', PackageType: { Id: 1, Name: 'Tape & Reel (TR)' }, StandardPricing: [{ BreakQuantity: 1000, UnitPrice: 0.4, TotalPrice: 400 }] },
      { DigiKeyProductNumber: 'P5555-ND', PackageType: { Id: 3, Name: 'Bulk' }, StandardPricing: [{ BreakQuantity: 1, UnitPrice: 1.03, TotalPrice: 1.03 }], MinimumOrderQuantity: 0 },
    ],
    QuantityAvailable: 0, ProductStatus: { Id: 0, Status: 'Active' },
    Parameters: [{ ParameterId: 3, ParameterText: 'Tolerance', ParameterType: 'String', ValueId: '1900', ValueText: '±20%' }],
    Category: { CategoryId: 3, ParentId: 0, Name: 'Capacitors', ProductCount: 0, NewProductCount: 0, ChildCategories: [] }, OtherNames: [],
  },
};

/**
 * MOUSER_ANSWER: field names from Mouser's API description (api.mouser.com/api/docs/v1, SearchResponseRoot and MouserPart, read
 * 2026-12-21). The VALUES ARE SYNTHETIC: no real answer was available without a key.
 */
export const MOUSER_ANSWER = {
  Errors: [],
  SearchResults: { NumberOfResult: 2, Parts: [
    { Availability: '1200 In Stock', AvailabilityInStock: '1200', DataSheetUrl: 'https://www.mouser.com/datasheet/example.pdf', Description: 'Thick Film Resistors - SMD 10 kOhms 100mW 0603 1%', ImagePath: 'https://www.mouser.com/images/example.jpg', Category: 'Thick Film Resistors - SMD', Manufacturer: 'YAGEO', ManufacturerPartNumber: 'RC0603FR-0710KL', MouserPartNumber: '603-RC0603FR-0710KL', ProductAttributes: [{ AttributeName: 'Packaging', AttributeValue: 'Cut Tape' }], PriceBreaks: [{ Quantity: 1, Price: '$0.10', Currency: 'USD' }, { Quantity: 10, Price: '$0.012', Currency: 'USD' }], ProductDetailUrl: 'https://www.mouser.com/ProductDetail/603-RC0603FR-0710KL' },
    { AvailabilityInStock: null, Description: 'Thick Film Resistors - SMD 10 kOhms 100mW 0603 1% AEC-Q200', Category: 'Thick Film Resistors - SMD', Manufacturer: 'YAGEO', ManufacturerPartNumber: 'RC0603FR-0710KLX', MouserPartNumber: '603-RC0603FR-0710KLX', ProductAttributes: [], PriceBreaks: [], ProductDetailUrl: '' },
  ] },
};
