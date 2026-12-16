import type {Handler} from '@netlify/functions';
import {getAdminClient} from './_auth';
import {billing} from './_homeBilling';

// Process the least recently checked eligible job on each tick.
export const handler:Handler=async()=>{
 try{await billing(getAdminClient(),'scheduled',{});return {statusCode:200,body:''};}
 catch{console.error('Home billing refresh failed');return {statusCode:500,body:''};}
};
