import mongoose from 'mongoose';
import {MongoMemoryServer} from 'mongodb-memory-server';
import {persistenceModels,initializePersistence} from '../../src/models/persistence.js';
export async function isolatedMongo(){
 const server=await MongoMemoryServer.create({instance:{dbName:'phase2_synthetic_test'}});
 const connection=await mongoose.createConnection(server.getUri(),{dbName:'phase2_synthetic_test',serverSelectionTimeoutMS:10000}).asPromise();
 const models=persistenceModels(connection);await initializePersistence(models);
 return {models,connection,server,async close(){await connection.close();await server.stop();}};
}
