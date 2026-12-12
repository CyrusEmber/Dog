const DEAD_ZONE = 0.18;

export function createGamepadInput(getGamepads = () => navigator.getGamepads?.() ?? []) {
  let index = null;
  let jumpHeld = false;
  let waitForBarkRelease = false;
  const movement = { moveX: 0, moveY: 0, sprint: false, jump: false, bark: false };

  return {
    get connected() { return index !== null; },
    cancelBark() { waitForBarkRelease = true; },

    update() {
      const pads = getGamepads();
      // Report a disconnect for one step before adopting a different pad.
      // Its neutral B button must not release the previous player's charge.
      const current = index === null
        ? pads.find(candidate => candidate?.connected && candidate.mapping === 'standard')
        : pads[index];
      const pad = current?.connected && current.mapping === 'standard' ? current : null;
      const nextIndex = pad?.index ?? null;
      const x = pad?.axes[0] ?? 0;
      const y = -(pad?.axes[1] ?? 0);
      const magnitude = Math.hypot(x, y);
      const strength = Math.min(1, Math.max(0, (magnitude - DEAD_ZONE) / (1 - DEAD_ZONE)));
      const scale = magnitude === 0 ? 0 : strength / magnitude;
      const jump = pad?.buttons[0]?.pressed ?? false;
      movement.moveX = scale ? x * scale : 0;
      movement.moveY = scale ? y * scale : 0;
      movement.sprint = pad?.buttons[7]?.pressed ?? false;
      const bark = pad?.buttons[1]?.pressed ?? false;
      if (nextIndex !== index) waitForBarkRelease = true;
      if (!bark) waitForBarkRelease = false;
      movement.bark = bark && !waitForBarkRelease;
      movement.jump = nextIndex === index && jump && !jumpHeld;
      jumpHeld = jump;
      index = nextIndex;
    },

    intent(camera) {
      return { ...movement, camYaw: camera.yaw, camPitch: camera.pitch };
    }
  };
}
