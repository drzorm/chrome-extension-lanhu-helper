// CDP CSS viewport metrics: zoom is browser zoom, scale is pinch/page scale.
// Never infer browser zoom from DPR, screenshot dimensions or visualViewport.scale.
const assertZoom = (metrics, viewport) => {
  const visual = metrics?.cssVisualViewport;
  const layout = metrics?.cssLayoutViewport;
  if (visual?.zoom !== 1 || visual?.scale !== 1
    || layout?.clientWidth !== viewport.width || layout?.clientHeight !== viewport.height
    || visual?.clientWidth !== viewport.width || visual?.clientHeight !== viewport.height
    || visual?.pageX !== 0 || visual?.pageY !== 0
    || visual?.offsetX !== 0 || visual?.offsetY !== 0
    || layout?.pageX !== 0 || layout?.pageY !== 0) {
    throw new Error('原生缩放核验失败：需要 Page.getLayoutMetrics 的 CSS zoom=1、scale=1 及匹配视口；字段缺失也阻塞，不推断或修复缩放');
  }
};
const assertZoomEvidence = (receipt) => {
  if (receipt.browserZoomVerified !== true || receipt.zoomVerification?.method !== 'cdp-css-viewport-v1') {
    throw new Error('缺少原生缩放核验证据');
  }
  assertZoom(receipt.zoomVerification.before, receipt.viewport);
  assertZoom(receipt.zoomVerification.after, receipt.viewport);
};
module.exports = { assertZoom, assertZoomEvidence };
