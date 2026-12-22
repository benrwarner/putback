/**
 * EasyEDA component answers for C2040 (RP2040) and C88224 (TB6612FNG).
 * Source: github.com/tscircuit/easyeda-converter, tests/assets/C2040.raweasy.json and C88224.raweasy.json
 * (MIT License, Copyright (c) 2024 tscircuit), read on 2026-12-21. Shortened: only the fields Partwall reads, two of
 * the drawing shapes, and the 3D outline without its lines. Those files hold the part itself; the {success, code, result}
 * wrapper is how the easyeda2kicad.py client reads the service.
 */
export const C2040 = {
  "success": true,
  "code": 0,
  "result": {
    "uuid": "c2754a5dac404cb1b757213b56759c67",
    "title": "RP2040",
    "description": "",
    "docType": 2,
    "type": 3,
    "thumb": "/component/c2754a5dac404cb1b757213b56759c67.png",
    "lcsc": {
      "id": 2392,
      "number": "C2040"
    },
    "szlcsc": {
      "id": 2392,
      "number": "C2040"
    },
    "dataStr": {
      "head": {
        "c_para": {
          "pre": "U?",
          "name": "RP2040",
          "package": "LQFN-56_L7.0-W7.0-P0.4-EP",
          "Contributor": "LCSC",
          "Supplier": "LCSC",
          "Supplier Part": "C2040",
          "Manufacturer": "Raspberry Pi(树莓派)",
          "Manufacturer Part": "RP2040",
          "JLCPCB Part Class": "Extended Part"
        }
      }
    },
    "packageDetail": {
      "uuid": "39e1b05b30bd4c64a6c9a1b67d9eb207",
      "title": "LQFN-56_L7.0-W7.0-P0.4-EP",
      "dataStr": {
        "head": {
          "c_para": {
            "package": "LQFN-56_L7.0-W7.0-P0.4-EP",
            "pre": "U?",
            "Contributor": "LCSC",
            "link": "https://atta.szlcsc.com/upload/public/pdf/source/20210621/C2040_96F425825606B7957D87DD32E2512CA9.pdf",
            "3DModel": "LQFN-56_L7.0-W7.0-P0.4-EP"
          }
        },
        "shape": [
          "CIRCLE~3970.4721~2999.2127~0.1181~0.2362~101~gge12582~0~~",
          "CIRCLE~3968.898~3002.756~0.5~1~12~gge545~0~~",
          "SVGNODE~{\"gId\":\"g1_outline\",\"nodeName\":\"g\",\"nodeType\":1,\"layerid\":\"19\",\"attrs\":{\"c_width\":\"27.6377\",\"c_height\":\"27.6377\",\"c_rotation\":\"0,0,0\",\"z\":\"0\",\"c_origin\":\"3984.252,3012.9925\",\"uuid\":\"76b360a9d4c54384a4e47d7e5af156df\",\"c_etype\":\"outline3D\",\"id\":\"g1_outline\",\"title\":\"LQFN-56_L7.0-W7.0-P0.4-EP\",\"layerid\":\"19\",\"transform\":\"scale(1) translate(0, 0)\"},\"childNodes\":[]}"
        ]
      }
    }
  }
};
export const C88224 = {
  "success": true,
  "code": 0,
  "result": {
    "uuid": "4cc4f74692ef47d8a13458c7a20fd2ed",
    "title": "TB6612FNG(O,C,8,EL",
    "description": "",
    "docType": 2,
    "type": 3,
    "thumb": "//image.easyeda.com/components/4cc4f74692ef47d8a13458c7a20fd2ed.png",
    "lcsc": {
      "id": 89402,
      "number": "C88224",
      "step": 1,
      "min": 1,
      "price": 1.1601,
      "stock": 1349,
      "url": "https://lcsc.com/product-detail/Motor-Drivers_TOSHIBA_TB6612FNG-O-C-8-EL_TB6612FNG-O-C-8-EL_C88224.html"
    },
    "szlcsc": {
      "id": 89402,
      "number": "C88224",
      "step": 1,
      "min": 1,
      "price": 7.72,
      "stock": 1594,
      "url": "http://www.szlcsc.com/product/details_89402.html",
      "image": "https://assets.lcsc.com/images/szlcsc/96x96/Motor-Drivers_TOSHIBA_TB6612FNG-OC8EL_TB6612FNG-OC8EL_C88224_front_10.jpg"
    },
    "dataStr": {
      "head": {
        "c_para": {
          "pre": "U?",
          "name": "TB6612FNG(O,C,8,EL",
          "package": "SSOP-24_L8.4-W5.8-P0.65-LS7.8-BL",
          "Supplier": "LCSC",
          "Manufacturer": "TOSHIBA(东芝)",
          "Manufacturer Part": "TB6612FNG(O,C,8,EL",
          "Supplier Part": "C88224",
          "JLCPCB Part Class": "Extended Part"
        }
      }
    },
    "packageDetail": {
      "uuid": "6fd45682c3374240a0303e7cad199b27",
      "title": "SSOP-24_L8.4-W5.8-P0.65-LS7.8-BL",
      "dataStr": {
        "head": {
          "c_para": {
            "pre": "U?",
            "package": "SSOP-24_L8.4-W5.8-P0.65-LS7.8-BL",
            "link": "https://item.szlcsc.com/299180.html",
            "Contributor": "lcsc",
            "3DModel": "SSOP-24_L8.4-W5.3-H2.0-LS7.8-P0.65"
          }
        },
        "shape": [
          "TRACK~0.6~3~~3983.5583 3008.7457 3983.5583 2991.2543 4016.4417 2991.2543 4016.4417 3008.7457 3983.5583 3008.7457~gge1072~0",
          "PAD~OVAL~3985.925~3013.744~1.4331~8.1969~1~~1~0~3985.925 3010.3621 3985.925 3017.1259~0~gge1002~0.0000~~Y~0~0.0000~0.2000~3985.9252,3013.7441",
          "SVGNODE~{\"gId\":\"g1_outline\",\"nodeName\":\"g\",\"nodeType\":1,\"layerid\":\"19\",\"attrs\":{\"c_width\":\"30.312939374\",\"c_height\":\"33.0708\",\"c_rotation\":\"0,0,90\",\"z\":\"0\",\"c_origin\":\"506.97,-438.45\",\"uuid\":\"47443b588a77418ba6b4ea51975c36c0\",\"c_etype\":\"outline3D\",\"id\":\"g1_outline\",\"title\":\"SSOP-24_L8.4-W5.3-H2.0-LS7.8-P0.65\",\"layerid\":\"19\",\"transform\":\"scale(1) translate(0, 0)\"},\"childNodes\":[]}"
        ]
      }
    }
  }
};
