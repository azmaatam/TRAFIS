const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assessPriority } = require('../server/report-priority');
const detection = JSON.stringify({ method: 'yolov8_onnx', state: 'estimated', damage_type: 'Lubang jalan' });
test('pothole and reported active lane enter priority triage', () => {
  assert.equal(assessPriority({ ai_recommendation: detection, road_context: 'active_lane' }).key, 'priority');
});
test('uncertain detection or context calls for manual review, not a low risk rating', () => {
  for (const input of [{ ai_recommendation: detection }, { road_context: 'active_lane' }, { ai_recommendation: '{', road_context: 'roadside' }]) {
    assert.equal(assessPriority(input).key, 'manual');
  }
});
test('other assessable reports enter normal review and completed reports leave queue', () => {
  assert.equal(assessPriority({ ai_recommendation: detection, road_context: 'roadside' }).key, 'standard');
  assert.equal(assessPriority({ status: 'terverifikasi', ai_recommendation: detection, road_context: 'active_lane' }), null);
});
