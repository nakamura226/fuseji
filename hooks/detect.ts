// 検出ロジックの本体は packages/core にある（Chrome 拡張と共有）。
// mod からは従来どおり './detect' で読めるよう再エクスポートする。
export * from '../packages/core/src/detect'
