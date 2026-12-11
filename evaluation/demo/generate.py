"""Render the original VisionIQ animation corpus and precompute public CLIP indexes."""

import argparse
import json
import math
import subprocess
from pathlib import Path
from contextlib import closing

import numpy as np
from PIL import Image, ImageDraw

from research.encoders.assets import REVISION
from research.encoders.clip import ClipEncoder
from research.media.frames import sample_frames
from research.retrieval.index import STATE_DIR

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "apps/web/public/demo"
WIDTH, HEIGHT, FPS, SHOT = 640, 360, 12, 6
CORPUS = {
    "development": (
        ("workbench", "At the workbench", ("guitar", "cup", "holding")),
        ("park", "An afternoon outdoors", ("sunflower", "cycling", "daisy")),
    ),
    "holdout": (
        ("courtyard", "Courtyard", ("basketball", "citrus", "watering")),
        ("terrace", "On the terrace", ("reading", "birdhouse", "mug")),
    ),
}


def person(draw, *, shift=0, shirt="#356e83", arms=None):
    def translated(points):
        return [(x + shift, y) for x, y in points]
    draw.line(translated([(305, 227), (283, 302), (248, 312)]), fill="#233444", width=20, joint="curve")
    draw.line(translated([(328, 225), (347, 303), (380, 309)]), fill="#233444", width=20, joint="curve")
    draw.rounded_rectangle((279 + shift, 125, 350 + shift, 237), radius=22, fill=shirt)
    draw.ellipse((288 + shift, 62, 343 + shift, 127), fill="#ca875e")
    draw.pieslice((285 + shift, 52, 345 + shift, 115), 185, 355, fill="#352d39")
    for arm in arms or ([(285, 146), (263, 186), (280, 212)], [(344, 146), (370, 184), (350, 214)]):
        draw.line(translated(arm), fill="#ca875e", width=15, joint="curve")


def guitar(draw, age, moving):
    hand = int(16 * math.sin(age * math.tau * 2)) if moving else -20
    person(draw, shirt="#536f9d", arms=([(285, 146), (258, 186), (274, 209 + hand)], [(344, 146), (370, 178), (401, 162)]))
    draw.ellipse((261, 177, 350, 250), fill="#b6602f", outline="#693d34", width=4)
    draw.ellipse((303, 155, 376, 222), fill="#c77740")
    draw.polygon([(335, 193), (467, 135), (475, 150), (342, 209)], fill="#6b493c")
    draw.ellipse((319, 186, 350, 215), fill="#48322c")
    for offset in range(0, 8, 2):
        draw.line((287, 224 + offset, 470, 141 + offset), fill="#f7d7a4", width=1)
    draw.ellipse((267, 199 + hand, 283, 218 + hand), fill="#ca875e")


def flower(draw, age, sunflower):
    base = 320 + int(12 * math.sin(age * math.tau / SHOT))
    draw.line((320, 321, base, 151), fill="#47785b", width=13)
    draw.ellipse((256, 226, 329, 252), fill="#4f9061")
    draw.ellipse((318, 252, 399, 280), fill="#4f9061")
    for petal in range(15):
        angle = petal * math.tau / 15
        x, y = base + math.cos(angle) * 54, 133 + math.sin(angle) * 54
        draw.ellipse((x - 25, y - 22, x + 25, y + 22), fill="#f2ab2f" if sunflower else "#ffe87a")
    draw.ellipse((base - 41, 92, base + 41, 174), fill="#624131" if sunflower else "#df9135")
    for yy in range(-24, 25, 11):
        for xx in range(-24, 25, 11):
            if xx**2 + yy**2 < 980:
                draw.ellipse((base + xx - 2, 131 + yy, base + xx + 2, 135 + yy), fill="#ac723c")


def render(scene, age):
    indoor = scene in {"guitar", "holding", "cup", "mug"}
    image = Image.new("RGB", (WIDTH, HEIGHT), "#efddbf" if indoor else "#c4dbe6")
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 254, WIDTH, HEIGHT), fill="#c5a78b" if indoor else "#9fb797")
    if indoor:
        draw.rounded_rectangle((45, 40, 190, 175), radius=8, fill="#a9c9d4", outline="#a88765", width=6)
        draw.line((117, 44, 117, 170), fill="#a88765", width=4)
    else:
        for x, y in ((100, 175), (502, 167), (567, 185)):
            draw.rectangle((x - 6, y, x + 6, 277), fill="#795f4b")
            draw.ellipse((x - 44, y - 55, x + 44, y + 29), fill="#79a382")
    delta = int(14 * math.sin(age * math.tau / SHOT))
    if scene in {"guitar", "holding"}:
        guitar(draw, age, scene == "guitar")
    elif scene in {"sunflower", "daisy"}:
        flower(draw, age, scene == "sunflower")
    elif scene in {"cup", "mug"}:
        draw.rectangle((108, 282, 533, 319), fill="#815e4e")
        color = "#b04c41" if scene == "cup" else "#496e95"
        draw.ellipse((354, 165, 439, 245), outline=color, width=14)
        draw.rounded_rectangle((221, 128, 395, 283), radius=26, fill=color)
        draw.ellipse((223, 119, 393, 150), fill="#f3c8ad")
        draw.ellipse((237, 126, 379, 146), fill="#774c36")
        for i in range(3):
            x = 273 + i * 35 + delta // 2
            draw.arc((x, 57, x + 20, 109), 80, 300, fill="#fff3da", width=4)
    elif scene == "cycling":
        for x in (232, 407):
            draw.ellipse((x - 53, 218, x + 53, 324), outline="#344859", width=8)
            for angle in range(0, 360, 60):
                radian = math.radians(angle + age * 135)
                draw.line((x, 271, x + 47 * math.cos(radian), 271 + 47 * math.sin(radian)), fill="#688292", width=2)
        draw.line([(232, 271), (295, 202), (330, 273), (232, 271), (368, 202), (407, 271)], fill="#be4e4b", width=9, joint="curve")
        person(draw, shift=-20, shirt="#415b89", arms=([(285, 146), (319, 177), (359, 190)], [(344, 146), (369, 183), (382, 181)]))
        draw.line([(301, 213), (334, 241 + delta), (331, 271)], fill="#233444", width=16)
    elif scene == "reading":
        person(draw, shift=-12, shirt="#826b9f", arms=([(285, 146), (250, 194), (302, 198)], [(344, 146), (392, 180), (350, 202)]))
        draw.polygon([(258, 163), (304, 176), (352, 161), (354, 213), (304, 222), (256, 206)], fill="#e8c26a", outline="#594654", width=4)
        draw.line((304, 176, 304, 222), fill="#8a6351", width=4)
        for i in range(3):
            draw.line((266, 177 + 8*i, 293, 184 + 8*i), fill="#836857", width=2)
    elif scene == "birdhouse":
        draw.rectangle((315, 205, 328, 317), fill="#795f4b")
        draw.rectangle((261, 139, 380, 237), fill="#d69e5d", outline="#845843", width=5)
        draw.polygon([(246, 146), (319, 83), (395, 146)], fill="#a55550")
        draw.ellipse((301, 158, 339, 196), fill="#634944")
        draw.line((315, 208, 357, 208), fill="#8c5d44", width=5)
        draw.ellipse((388 + delta, 150, 421 + delta, 172), fill="#556c7b")
        draw.polygon([(421 + delta, 154), (434 + delta, 160), (422 + delta, 164)], fill="#ebb45e")
    elif scene == "watering":
        person(draw, shift=-70, shirt="#914f63", arms=([(285, 146), (280, 185), (296, 212)], [(344, 146), (361, 185), (385, 204)]))
        draw.rounded_rectangle((318, 188, 389, 241), radius=16, fill="#59a6a1")
        draw.line((372, 225, 439, 191), fill="#59a6a1", width=14)
        for i in range(4):
            x = 442 + 5 * i
            y = 203 + 13 * i + delta // 2
            draw.ellipse((x, y, x + 5, y + 8), fill="#5796b6")
        draw.polygon([(439, 278), (503, 278), (491, 320), (450, 320)], fill="#ac6651")
        draw.line((474, 283, 471, 240), fill="#557d58", width=5)
        draw.ellipse((450, 241, 470, 258), fill="#668b58")
        draw.ellipse((472, 231, 491, 249), fill="#668b58")
    else:
        radius = 75 if scene == "basketball" else 67
        x, y = 320 + delta, 193
        draw.ellipse((x-radius+9, 274, x+radius-9, 290), fill="#89977e")
        draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill="#e88639")
        if scene == "basketball":
            draw.ellipse((x-26, y-radius, x+26, y+radius), outline="#673f34", width=5)
            draw.line((x-radius, y, x+radius, y), fill="#673f34", width=5)
            draw.arc((x-radius, y-30, x+radius, y+30), 190, 350, fill="#673f34", width=5)
        else:
            draw.ellipse((x-6, y-radius-18, x+57, y-radius+7), fill="#47785b")
    return image


def write_video(path, scenes):
    command = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{WIDTH}x{HEIGHT}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "19",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as process:
        with process.stdin as stream:
            for scene in scenes:
                for frame in range(SHOT * FPS):
                    stream.write(render(scene, frame / FPS).tobytes())
        if process.wait():
            raise RuntimeError("FFmpeg could not render the demo video")


def prepare_clip(encoder, directory, clip_id, title, scenes):
    path = directory / f"{clip_id}.mp4"
    write_video(path, scenes)
    times, images, previews = [], [], []
    with closing(sample_frames(path, 1.0)) as frames:
        for time, image in frames:
            times.append(time)
            images.append(image)
            preview = image.copy()
            preview.thumbnail((224, 224))
            name = f"{clip_id}-{len(times)-1:02}.jpg"
            preview.save(directory / name, quality=78)
            previews.append(name)
    vectors = np.concatenate([encoder.images(images[i:i+4]) for i in range(0, len(images), 4)])
    vectors.astype("<f4").tofile(directory / f"{clip_id}.f32")
    return {
        "id": clip_id, "title": title, "duration": len(scenes) * SHOT,
        "video": path.name, "times": times, "previews": previews, "vectors": f"{clip_id}.f32",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=CORPUS)
    args = parser.parse_args()
    encoder = ClipEncoder("cpu")
    for split, entries in CORPUS.items():
        if args.split and args.split != split:
            continue
        directory = PUBLIC if split == "development" else STATE_DIR / "demo-holdout"
        directory.mkdir(parents=True, exist_ok=True)
        clips = [prepare_clip(encoder, directory, *entry) for entry in entries]
        manifest = {
            "version": 1, "model": "openai/clip-vit-base-patch32", "revision": REVISION,
            "precision": "fp32", "dimension": 512, "interval": 1, "license": "CC0-1.0", "clips": clips,
        }
        (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        print(f"{split}: {len(clips)} clips; {sum(len(clip['times']) for clip in clips)} frames")


if __name__ == "__main__":
    main()
