"""The committed reach envelopes against what they were computed from."""

from anvil_web import reach


def test_every_variant_has_an_envelope_computed_from_its_description_as_it_stands() -> None:
    for variant in reach.variants():
        envelope = reach.read(variant=variant)
        regenerate = (
            f"run `uv run python -m anvil_web.reach --variant {variant}` in the backend's directory and commit the file"
        )
        assert envelope is not None, f"{variant} has no reach envelope; {regenerate}"
        robot = reach.unit(variant=variant)
        expected = reach.inputs_sha256(robot=robot, samples=envelope["samples"])
        assert envelope["inputs_sha256"] == expected, f"{variant}'s reach envelope is stale; {regenerate}"
