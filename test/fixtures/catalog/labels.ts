/**
 * Raw bag label texts from InvenTree's tests, src/backend/InvenTree/plugin/builtin/suppliers/test_supplier_barcodes.py
 * (MIT License, Copyright (c) 2017 - InvenTree Developers), read on 2026-12-21. The DigiKey padding field is shortened.
 */
export const DIGIKEY = '[)>\x1e06\x1dP296-LM358BIDDFRCT-ND\x1d1PLM358BIDDFR\x1dK\x1d1K72991337\x1d10K85781337\x1d11K1\x1d4LPH\x1dQ10\x1d11ZPICK\x1d12Z15221337\x1d13Z361337\x1d20Z000000000000';
export const DIGIKEY_30P = '[)>\x1e06\x1d30P296-LM358BIDDFRCT-ND\x1dK\x1d1K72991337\x1d10K85781337\x1d11K1\x1d4LPH\x1dQ10\x1d11ZPICK\x1d12Z15221337\x1d13Z361337\x1d20Z000000000000';
export const MOUSER = '[)>\x1e06\x1dKP0-1337\x1d14K011\x1d1PMC34063ADR\x1dQ3\x1d11K073121337\x1d4LMX\x1d1VTI\x1e\x04';
export const MOUSER_OLD = '>[)>06\x1dK21421337\x1d14K033\x1d1PLDK320ADU33R\x1dQ32\x1d11K060931337\x1d4LCN\x1d1VSTMicro';
export const LCSC = '{pbn:PICK2009291337,on:SO2009291337,pc:C312270,pm:ST-1-102-A01-T000-RS,qty:2,mc:,cc:1,pdi:34421807}';
/**
 * SYNTHETIC: the field order of DigiKey's newer label (P, 1P, 30P, K, 1K, 10K, 9D, 1T, 11K, 4L, Q, 11Z...) from
 * forum.digikey.com/t/digikey-product-labels-decoding-digikey-barcodes/41097, with the part and order numbers from above.
 */
export const DIGIKEY_NEW = '[)>\x1e06\x1dP296-LM358BIDDFRCT-ND\x1d1PLM358BIDDFR\x1d30P296-LM358BIDDFRCT-ND\x1dK\x1d1K72991337\x1d10K85781337\x1d9D2310\x1d1T3175\x1d11K1\x1d4LPH\x1dQ10\x1d11ZPICK\x1d12Z15221337\x1d13Z361337\x1d20Z0000';
