const DEAD_ZONE = 0.18;

export function createGamepadInput(getGamepads = () => navigator.getGamepads?.() ?? []) {
  let index = null;
  let jumpHeld = false;
  const movement = { moveX: 0, moveY: 0, sprint: false, jump: false, bark: false };

  return {
    get connected() { return index !== null; },

    update() {
      const pads = getGamepads();
      const current = index === null ? null : pads[index];
      const pad = current?.connected && current.mapping === 'standard' ? current : pads.find(candidate =>
        candidate?.connected && candidate.mapping === 'standard');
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
      movement.bark = pad?.buttons[1]?.pressed ?? false;
      movement.jump = nextIndex === index && jump && !jumpHeld;
      jumpHeld = jump;
      index = nextIndex;
    },

    intent(camera) {
      return { ...movement, camYaw: camera.yaw, camPitch: camera.pitch };
    }
  };
}
