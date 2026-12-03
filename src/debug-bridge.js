/**
 * Exposes window.__LUKA_VALA__ inspection & test harness handle, keeping main.js concise.
 */

export function attachWindowDebugBridge({
  car, player, traffic, pedestrians, police, wanted, combat, delivery, garage,
  camState, world, qualityState, playTimeRef, buildSnapshot, flushAndSync,
  saveAdapter, syncSaveWarning, handleContextAction, applyTranslations,
  setPaused, dealershipUI, garageUI, getRenderCount, perfReport = null,
  getActiveRagdollsCount = () => 0,
  mission = null, missionCar = null, cutscene = null, subtitles = null, missionLoop = null,
}) {
  window.__LUKA_VALA__ = {
    getCar: () => car,
    getPlayer: () => player,
    getTraffic: () => traffic,
    getPedestrians: () => pedestrians,
    getPolice: () => police,
    getWanted: () => wanted,
    getCombat: () => combat,
    getDelivery: () => delivery,
    getGarage: () => garage,
    getMission: () => mission,
    getMissionCar: () => missionCar,
    getCutscene: () => cutscene,
    getSubtitles: () => subtitles,
    getMode: () => player.mode,
    getCamera: () => camState,
    getBuildingBoxes: () => world.buildingBoxes,
    getNightMode: () => world.getNightMode(),
    getQuality: () => ({ ...qualityState }),
    getRenderCount,
    getRenderStats: () => ({ ...world.renderer.info.render }),
    getChunkStats: () => (world.getChunkStats ? world.getChunkStats() : null),
    getPerfReport: () => perfReport,
    getActiveRagdollsCount,
    getPlayTimeMs: () => playTimeRef(),
    getSaveSnapshot: buildSnapshot,
    flushSaveNow: flushAndSync,
    simulateStorageFailure: (fail) => { saveAdapter.setSimulatedFailure(fail); syncSaveWarning(); },
    enterOrExit: handleContextAction,
    offerMission: () => missionLoop?.offerFromGiver(),
    setNightMode: (night) => { world.setNightMode(night); applyTranslations(night); },
    setPaused,
    openDealership: () => dealershipUI.open(),
    openGarage: () => garageUI.open(),
    closeModals: () => { dealershipUI.close(); garageUI.close(); setPaused(false); },
  };
}
