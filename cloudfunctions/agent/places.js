'use strict';
/**
 * 团队地点表（唯一维护源：项目 config/places.js，由 node sync.js 从中同步；
 * 本文件为部署副本，来源与《地点表.json》一致，改动请先改 config/places.js）。
 */
module.exports = {
  "PICKUP_POINTS": [
    { "value": "east_gate_rack", "label": "东门外卖架", "aliases": ["东门", "东门架子"] },
    { "value": "south_gate_rack", "label": "南门外卖架", "aliases": ["南门"] },
    { "value": "west_gate_station", "label": "西门快递驿站", "aliases": ["西门"] },
    { "value": "north_gate_station", "label": "北门快递驿站", "aliases": ["北门"] },
    { "value": "cainiao_station", "label": "菜鸟驿站（图书馆侧）", "aliases": ["菜鸟", "图书馆"] }
  ],
  "DROPOFF_POINTS": [
    { "value": "dorm_1", "label": "1栋楼下" },
    { "value": "dorm_2", "label": "2栋楼下" },
    { "value": "dorm_3", "label": "3栋楼下" },
    { "value": "dorm_4", "label": "4栋楼下" },
    { "value": "dorm_5", "label": "5栋楼下" },
    { "value": "dorm_6", "label": "6栋楼下" },
    { "value": "dorm_7", "label": "7栋楼下" },
    { "value": "dorm_8", "label": "8栋楼下" }
  ]
};
