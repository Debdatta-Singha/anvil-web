import { call, client } from './client'

export const loadSoftware = () => call(client.GET('/api/v1/system/software'))
export const loadNewestBeta = () => call(client.GET('/api/v1/system/software/beta'))
export const loadRemoteSupport = () => call(client.GET('/api/v1/system/remote-support'))
export const loadPort = () => call(client.GET('/api/v1/system/port'))
