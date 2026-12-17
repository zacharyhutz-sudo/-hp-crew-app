import type {Handler} from '@netlify/functions';
import {getAdminClient} from './_auth';
import {deliver} from './_project';

export const handler:Handler=async()=>{
 try{await deliver(getAdminClient());return {statusCode:200,body:''};}
 catch{return {statusCode:500,body:'Could not process alerts'};}
};
