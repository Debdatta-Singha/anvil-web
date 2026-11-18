# Absolute and delta actions

A policy's action says where the arms go. An absolute action says it outright: these joint positions, this gripper
pose. A delta action says it from where the arms were: this far from the observation the policy was given. Which one a
policy outputs is decided by how it was trained, and the deployment has to match it; nothing in an action says which
it is.

A policy trained on episodes exported from the web app learns absolute joint actions: the export's `action` is the
joint positions the arms were commanded, beside `observation.state`, the positions they measured. A policy trained to
output `action - observation.state` outputs deltas.

## From the observation, not from where the arm is now

A delta counts from the observation the policy inferred it from. By the time an action is sent, the arm has moved on:
inference took time, and so did getting the action to the box. Added to wherever the arm is when the action arrives, a
delta would be off by how far the arm moved meanwhile, and a policy that infers a chunk of actions from one
observation would have each step land from a different place, the error adding up along the chunk. Counted from the
observation, every step of a chunk goes where the policy meant, however late it is sent, and sending one step again
moves the arm no further.

It counts from what the arm measured, not from what it was last commanded, because that is what the policy observed.
The two differ a little: an arm held against gravity sits a little short of its target. A policy trained on
`action - observation.state` has that gap in its actions and makes it up.

## Only absolute targets reach the loop

Each controller follows the latest command it was sent: one that arrives before the loop has picked up the one before
replaces it. Absolute targets make that safe, since a skipped one says nothing the next does not. A delta skipped would
be a move lost, so deltas are made absolute before they are sent, by the script, or by the web app for a program
sending over HTTP.

## The frame of a pose delta

A joint delta means one thing. A gripper pose delta means a move and a turn along some axes, and policies are trained
with one of two:

- **The world frame**: up is up, wherever the gripper points. The world frame is the workcell's, the frame its arms are
  mounted in, which is not an arm's base frame unless the arm stands at the origin unturned.
- **The gripper's own frame**: forward is where the gripper points, as the observation had it.

A turn is a rotation vector: about its direction, by its length in radians. In the world frame it turns the gripper
about the world's axes, through the tool frame's origin; in the gripper's frame, about the gripper's own.
