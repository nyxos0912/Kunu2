import { expect, test } from '@playwright/test';

test.describe('Birthday Party Room single-room multiplayer flow', () => {
  test('allows 4 players to enter the shared room, disables taken Birthday Boy role, and shows mobile joystick & fullscreen', async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const f1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const f2Ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const f3Ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    const host = await hostCtx.newPage();
    const f1 = await f1Ctx.newPage();
    const f2 = await f2Ctx.newPage();
    const f3 = await f3Ctx.newPage();

    try {
      // Host enters the single shared room as Birthday Boy
      await host.goto('/');
      await expect(host.getByTestId('connection-status')).toContainText('Online');
      await expect(host.getByTestId('btn-fullscreen')).toBeVisible();
      await host.getByTestId('input-player-name').fill('Maya');
      await host.getByTestId('role-birthday-boy').click();
      await host.getByTestId('submit-room-action').click();
      await expect(host.getByTestId('hud-player-count')).toContainText('1/4');

      // Mobile friend sees Birthday Boy taken, mobile joystick visible, and fullscreen button visible
      await f1.goto('/');
      await expect(f1.getByTestId('lobby-occupancy')).toContainText('1/4');
      await expect(f1.getByTestId('role-birthday-boy')).toBeDisabled();
      await f1.getByTestId('input-player-name').fill('Sam');
      await f1.getByTestId('submit-room-action').click();
      await expect(f1.getByTestId('hud-player-count')).toContainText('2/4');
      await expect(f1.getByTestId('mobile-joystick')).toBeVisible();
      await expect(f1.getByTestId('btn-fullscreen')).toBeVisible();

      // Remaining 2 friends join
      await f2.goto('/');
      await f2.getByTestId('input-player-name').fill('Chloe');
      await f2.getByTestId('submit-room-action').click();
      await expect(f2.getByTestId('hud-player-count')).toContainText('3/4');

      await f3.goto('/');
      await f3.getByTestId('input-player-name').fill('Dev');
      await f3.getByTestId('submit-room-action').click();
      await expect(f3.getByTestId('hud-player-count')).toContainText('4/4');

      await expect(host.getByTestId('hud-player-count')).toContainText('4/4');
      await expect(host.getByTestId('hud-player-list')).toContainText('Maya');
      await expect(host.getByTestId('hud-player-list')).toContainText('Sam');
      await expect(host.getByTestId('hud-player-list')).toContainText('Chloe');
      await expect(host.getByTestId('hud-player-list')).toContainText('Dev');
    } finally {
      await hostCtx.close();
      await f1Ctx.close();
      await f2Ctx.close();
      await f3Ctx.close();
    }
  });
});
