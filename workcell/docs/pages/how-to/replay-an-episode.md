# Replay an episode

Play a recorded episode on the robot again: the arms ease from where they stand to where the episode starts, play it
at its recorded pace or slower, and hold where it ended. This runs in the sim as it is, recording the episode it
replays first.

```python
--8<-- "replay_episode.py"
```

1. **Open the episode** with [`EpisodeReplay`][anvil.apps.EpisodeReplay], for the robot that is running. It refuses an
   episode recorded on other arms, variants or grippers. Choose what to play back with
   [`ReplayMode`][anvil.apps.ReplayMode]: the joint angles the arms were driven to, the commands each controller was
   sent, or what the drives were told. `speed` below 1 plays it slower.
2. **Hold the controllers it names** in the runtime: the joint trajectory controller for the approach, and the joint
   controller for the rest, or, replaying commands, every controller the episode was driven by.
3. **Poll it at a steady pace**, with the time since the first poll and the measured joints.
   [`poll`][anvil.apps.EpisodeReplay.poll] says which controller should be active and what command is due now: activate
   that controller when it changes, and send the command when there is one. Stop polling once the phase is
   [`HOLDING`][anvil.apps.ReplayPhase.HOLDING]; the arms hold where the episode ended.

An episode recorded on real drives carries which ones in [`EpisodeReplay.hardware`][anvil.apps.EpisodeReplay.hardware];
compare it with the bench's [`Report.hardware`][anvil.hw.Report.hardware] to know whether this is the same physical
robot. Commands replayed run under the settings in effect now, so other gains or IK parameters change what the arms
do.
