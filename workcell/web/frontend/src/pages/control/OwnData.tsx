import { Radio } from 'lucide-react'
import { useEffect, useState } from 'react'

import { call, client, type Schemas } from '@/api/client'
import { Button } from '@/components/ui/Button'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/Dialog'
import { cn } from '@/lib/utils'

/** The two examples: JSON with a JSON Schema, which needs nothing installed, and protobuf, a schema of the program's own. */
type Example = 'json' | 'protobuf'

const CHANNEL_SHAPE = `{"topic": "/wrist/force",
 "message_encoding": "json" | "protobuf",
 "schema": {"name": "WristForce", "encoding": "jsonschema" | "protobuf",
            "data": "<the schema, base64>"}}`

/** How a channel's messages may be encoded, the ones an export to LeRobot reads ahead of the ones it does not. */
const ENCODINGS = [
  {
    name: 'Preferred',
    encodings: ['json', 'protobuf'],
    means: 'Recorded, plotted by any MCAP viewer, and read by Export to LeRobot, so a policy can train on it.',
  },
  {
    name: 'Also recorded',
    encodings: ['cdr', 'ros1', 'flatbuffer', 'cbor', 'msgpack'],
    means: 'Recorded and plotted by an MCAP viewer, but never in a LeRobot dataset.',
  },
]

const MESSAGES_SHAPE = `{"messages": [{"topic": "/wrist/force",
               "data": "<one message, encoded as its channel says, base64>",
               "t_ns": 1234567890}]}`

function snippet(base: string, example: Example): string {
  const json = example === 'json'
  const imports = json
    ? 'import base64, json, time, urllib.request'
    : `import base64, json, time, urllib.request

from google.protobuf import descriptor_pb2
from acme_pb2 import WristForce  # your message, compiled by protoc`
  const helpers = `URL = "${base}"

def send(method, path, body):
    request = urllib.request.Request(URL + path, data=json.dumps(body).encode(), method=method,
                                     headers={"Content-Type": "application/json"})
    urllib.request.urlopen(request).close()

def b64(data):
    return base64.b64encode(data).decode()`
  const declare = json
    ? `SCHEMA = {"type": "object", "properties": {"f_n": {"type": "number"}}}
send("PUT", "/channels", {"topic": "/wrist/force", "message_encoding": "json",
     "schema": {"name": "WristForce", "encoding": "jsonschema", "data": b64(json.dumps(SCHEMA).encode())}})`
    : `def file_descriptor_set(message):  # its .proto and every file it imports
    files, todo, seen = descriptor_pb2.FileDescriptorSet(), [message.DESCRIPTOR.file], set()
    while todo:
        file = todo.pop()
        if file.name not in seen:
            seen.add(file.name)
            todo.extend(file.dependencies)
            file.CopyToProto(files.file.add())
    return files.SerializeToString()

send("PUT", "/channels", {"topic": "/wrist/force", "message_encoding": "protobuf",
     "schema": {"name": WristForce.DESCRIPTOR.full_name, "encoding": "protobuf",
                "data": b64(file_descriptor_set(WristForce))}})`
  const encoded = json ? 'json.dumps({"f_n": f_n}).encode()' : 'WristForce(f_n=f_n).SerializeToString()'
  return `${imports}

${helpers}

${declare}

while True:  # one POST every 20 ms carries every reading since the last
    readings = my_sensor.read()  # [(t_ns, f_n)], t_ns from time.monotonic_ns()
    send("POST", "/messages", {"messages": [
        {"topic": "/wrist/force", "t_ns": t_ns, "data": b64(${encoded})}
        for t_ns, f_n in readings]})
    time.sleep(0.02)`
}

/** What a channel is, said in one line: its topic, how its messages are encoded and the schema they follow. */
function channelText(channel: Schemas['DeclaredChannel']): string {
  const schema = channel.schema
  return `${channel.message_encoding}${schema ? ` · ${schema.name} (${schema.encoding})` : ''}`
}

/**
 * How a program of the customer's own, a sensor reader say, adds its readings to every episode recorded here: declare a
 * channel with its schema, in an encoding an export to LeRobot reads or one it does not, then post messages on it, with
 * an example to copy for JSON and for protobuf, and the channels the box has declared now, read as the dialog opens,
 * each with whether an export reads it.
 */
export function OwnData() {
  const [open, setOpen] = useState(false)
  const [example, setExample] = useState<Example>('json')
  const [channels, setChannels] = useState<Schemas['DeclaredChannel'][] | null>(null)
  useEffect(() => {
    if (open) call(client.GET('/api/v1/recording/channels')).then(setChannels, () => setChannels(null))
  }, [open])
  const base = `${window.location.origin}/api/v1/recording`

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="quiet" size="sm">
          <Radio className="size-4" />
          Log your own data
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Log your own data"
        description="Your program, a sensor reader say, adds its readings to every episode recorded here, over HTTP, from the robot’s computer or another. Each reading goes in on a channel of yours, with the schema that decodes it, so any MCAP viewer plots it beside the robot and Export to LeRobot can make it a column of a dataset."
        className="max-w-180"
      >
        <div className="flex flex-col gap-4 text-[14px]" data-testid="own-data">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-muted">1. Declare a channel, each time your program starts</h3>
            <span>
              <code>PUT {base}/channels</code>
            </span>
            <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-[12px]">{CHANNEL_SHAPE}</pre>
            <dl className="flex flex-col gap-1.5" data-testid="own-data-encodings">
              {ENCODINGS.map((kind) => (
                <div key={kind.name} className="flex flex-wrap items-baseline gap-x-3">
                  <dt className="w-28 shrink-0 font-semibold">{kind.name}</dt>
                  <dd className="flex min-w-0 flex-1 flex-col">
                    <code>{kind.encodings.join(' · ')}</code>
                    <span className="text-muted">{kind.means}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <span className="text-muted">
              A protobuf schema is the message&apos;s serialized <code>FileDescriptorSet</code>, a JSON Schema its text.
              JSON can go without one. Refused, saying why, if it would not decode.
            </span>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-muted">2. Post its messages</h3>
            <span>
              <code>POST {base}/messages</code>
            </span>
            <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-[12px]">{MESSAGES_SHAPE}</pre>
            <span className="text-muted">
              <code>t_ns</code> is when the reading was taken, from <code>time.monotonic_ns()</code> on the robot&apos;s
              computer. From another machine, leave it out: the reading is stamped as it arrives. Post while nothing
              records and it is dropped, so a program can post all the time.
            </span>
          </section>
          <section className="flex flex-col gap-2">
            <span className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-muted">For example, from Python</h3>
              <span className="flex gap-1" role="group" aria-label="Example">
                {(['json', 'protobuf'] as const).map((one) => (
                  <button
                    key={one}
                    type="button"
                    aria-pressed={one === example}
                    onClick={() => setExample(one)}
                    className={cn(
                      'cursor-pointer rounded-md px-2.5 py-1 text-[13px] font-medium',
                      one === example ? 'bg-ink text-white' : 'bg-surface hover:bg-surface-2'
                    )}
                  >
                    {one === 'json' ? 'JSON, nothing to install' : 'Protobuf'}
                  </button>
                ))}
              </span>
            </span>
            <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-[12px]">
              {snippet(base, example)}
            </pre>
            <span className="text-muted">
              A script of your own built on the <code>anvil</code> SDK records the same way, with{' '}
              <code>anvil.recorder.Channel</code> and its recorder&apos;s <code>declare</code> and <code>log</code>.
            </span>
          </section>
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold text-muted">Declared now</h3>
            {channels === null ? (
              <span className="text-muted">…</span>
            ) : channels.length === 0 ? (
              <span className="text-muted">No channels yet.</span>
            ) : (
              <ul className="flex flex-col gap-1">
                {channels.map((channel) => (
                  <li key={channel.topic} className="flex flex-wrap gap-x-3 font-mono text-[13px]">
                    <span className="font-semibold">{channel.topic}</span>
                    <span className="text-muted">{channelText(channel)}</span>
                    <span className={cn('font-sans', channel.exported ? 'text-muted' : 'text-warn')}>
                      {channel.exported ? 'can go in a LeRobot dataset' : 'never in a LeRobot dataset'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
