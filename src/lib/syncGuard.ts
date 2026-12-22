let applyingCloudSnapshot = false

export function isApplyingCloudSnapshot(): boolean {
  return applyingCloudSnapshot
}

export function setApplyingCloudSnapshot(value: boolean): void {
  applyingCloudSnapshot = value
}
