const DEVICE_TYPES = Object.freeze({
  PHYSICAL: 'PHYSICAL_USB_ANDROID',
  VIRTUAL: 'BUILT_IN_VIRTUAL_ANDROID'
});

/**
 * Normalizes dual-device state without coupling physical USB ADB and built-in virtual Android.
 */
function buildDualDeviceSnapshot({
  physicalDevices = [],
  activePhysicalSerial = '',
  physicalMirroring = false,
  virtualInstances = [],
  activeVirtualId = '',
  activeTargetType = DEVICE_TYPES.PHYSICAL,
  internetOnline = true
} = {}) {
  const physicalList = Array.isArray(physicalDevices) ? physicalDevices : [];
  const selectedPhysical = physicalList.find(d => d.serial === activePhysicalSerial) || physicalList[0] || null;

  const virtualList = Array.isArray(virtualInstances) ? virtualInstances : [];
  const managedVirtual = virtualList.filter(v => v.source === 'managed');
  const selectedVirtual =
    managedVirtual.find(v => v.id === activeVirtualId) ||
    virtualList.find(v => v.id === activeVirtualId) ||
    managedVirtual[0] ||
    virtualList[0] ||
    null;

  const normalizedTarget =
    activeTargetType === DEVICE_TYPES.VIRTUAL ? DEVICE_TYPES.VIRTUAL : DEVICE_TYPES.PHYSICAL;

  return {
    internetOnline: Boolean(internetOnline),
    offlinePhysicalReady: true,
    activeTargetType: normalizedTarget,
    physical: {
      deviceType: DEVICE_TYPES.PHYSICAL,
      deviceId: selectedPhysical?.serial || null,
      transport: 'usb-adb',
      connectedCount: physicalList.length,
      connected: Boolean(selectedPhysical && selectedPhysical.state === 'device'),
      mirroring: Boolean(physicalMirroring),
      state: selectedPhysical?.state || 'disconnected'
    },
    virtual: {
      deviceType: DEVICE_TYPES.VIRTUAL,
      deviceId: selectedVirtual?.id || null,
      adbSerial: selectedVirtual?.adbSerial || null,
      avdName: selectedVirtual?.avdName || null,
      transport: 'grpc+isolated-adb',
      instanceCount: managedVirtual.length,
      running: selectedVirtual?.state === 'running',
      state: selectedVirtual?.state || 'stopped'
    }
  };
}

module.exports = {
  DEVICE_TYPES,
  buildDualDeviceSnapshot
};
