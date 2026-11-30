import { call, client } from './client'
import { attachModeTeleop } from './teleop'

/** Every arm floating under the hand on gravity compensation alone, from a robot active or not: brought up if it is
 * down, and the driver that has the arms, teleop or a replay, let go of first. */
export async function startFloat(): Promise<void> {
  const robot = await call(client.GET('/api/v1/robot'))
  if (robot.phase === 'down') await call(client.POST('/api/v1/robot'))
  const attached = (await call(client.GET('/api/v1/driver'))).name ?? null
  if (attached !== null && attached !== 'float') await call(client.DELETE('/api/v1/driver'))
  await call(client.PUT('/api/v1/driver', { body: { name: 'float', options: {} } }))
}

/** The arms held where they stand, under their tunings again, and handed back to the mode's teleop on a robot homed,
 * as Activate would; one not homed, brought up by the float, waits for Activate to home it first. */
export async function stopFloat(): Promise<void> {
  await call(client.DELETE('/api/v1/driver'))
  const robot = await call(client.GET('/api/v1/robot'))
  if (robot.phase === 'up' && robot.homed) await attachModeTeleop()
}
