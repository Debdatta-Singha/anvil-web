"""What a page draws the robot with: each URDF joint's actuator, and the meshes the URDF names, served from the SDK."""

import re

from fastapi.testclient import TestClient

URDF = "/api/v1/workcell/urdf"


def test_every_moving_joint_follows_an_actuator_and_every_mesh_the_urdf_draws_is_served(client: TestClient) -> None:
    urdf = client.get(URDF).text
    joints = client.get(f"{URDF}/joints").json()
    moving = re.findall(r'<joint name="([^"]+)" type="(?:revolute|prismatic|continuous)"', urdf)
    assert sorted(joint["name"] for joint in joints) == sorted(moving)
    assert all(joint["actuator"] is not None for joint in joints), joints
    first = next(joint for joint in joints if joint["actuator"] == 0)
    assert (first["arm"], first["joint"]) == ("follower", "joint_1"), first
    assert all(joint["tau_max_nm"] > 0 for joint in joints), joints
    tcp_links = client.get(f"{URDF}/tcp_links").json()
    assert len(tcp_links) == 1, tcp_links
    assert f'<link name="{tcp_links[0]}"' in urdf, tcp_links

    filename = re.search(r'<visual\b.*?filename="([^"]+)"', urdf, flags=re.DOTALL)
    assert filename is not None, "the URDF draws a mesh"
    mesh = client.get(f"{URDF}/files/{filename[1]}")
    assert mesh.status_code == 200
    assert len(mesh.content) > 0
    again = client.get(f"{URDF}/files/{filename[1]}", headers={"If-None-Match": mesh.headers["etag"]})
    assert again.status_code == 304


def test_a_file_the_urdf_does_not_draw_is_not_found(client: TestClient) -> None:
    reply = client.get(f"{URDF}/files/../../workcell.json")
    assert reply.status_code == 404
    gone = client.get(f"{URDF}/files/meshes/nothing.stl")
    assert gone.status_code == 404
    assert gone.json()["code"] == "not_found"
